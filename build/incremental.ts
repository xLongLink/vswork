/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { $, SHA256 } from 'bun';

import { isClientSource, mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS } from '../web/core/build/transpile.ts';
import { extensionNames } from '../web/extensions/build/extensionProjects.mts';

const STATE_SCHEMA = 2;
const BUILD_RECIPE = 6;
const BUILD_SCOPES = ['web', 'api', 'build', 'package.json', 'bun.lock', 'bunfig.toml'];
type Fingerprint = string | null;
type LaneMode = 'skip' | 'incremental' | 'full';
type BuildLane = 'client' | 'extensions';
const buildLanes: readonly BuildLane[] = ['client', 'extensions'];

export interface BuildFastState {
    readonly schema: number;
    readonly recipe: number;
    readonly environment: string;
    readonly client?: BuildFastSnapshot;
    readonly extensions?: BuildFastSnapshot;
}

export interface BuildFastSnapshot {
    readonly head: string;
    readonly dirty: Record<string, Fingerprint>;
}

export interface BuildFastPlan {
    readonly reason: string;
    readonly changedPaths: readonly string[];
    readonly client: LaneMode;
    readonly extensions: LaneMode;
    readonly selectedExtensions?: string[];
}

export type BuildFastChanges = Readonly<Record<BuildLane, readonly string[]>>;

export interface StateReadResult {
    readonly state: BuildFastState | undefined;
    readonly reason: string | undefined;
}

export interface OutputStatus {
    readonly client: boolean;
    readonly extensions: boolean;
}

export function computeChangedPaths(
    saved: BuildFastSnapshot | undefined,
    current: BuildFastSnapshot,
    committedPaths: readonly string[]
): string[] {
    if (!saved) {
        return [];
    }

    const changed = new Set(committedPaths);
    for (const file of Object.keys({ ...saved.dirty, ...current.dirty })) {
        if (saved.dirty[file] !== current.dirty[file]) changed.add(file);
    }
    return [...changed].sort();
}

function incompatibility(state: BuildFastState, environment: string): string | undefined {
    if (state.schema !== STATE_SCHEMA || state.recipe !== BUILD_RECIPE) {
        return 'incremental state schema or recipe changed';
    }
    if (state.environment !== environment) return 'build environment changed';
    return undefined;
}

export function createBuildFastState(
    saved: BuildFastState | undefined,
    environment: string,
    snapshot: BuildFastSnapshot,
    clientOnly: boolean
): BuildFastState {
    const previous = saved && !incompatibility(saved, environment) ? saved.extensions : undefined;
    return {
        schema: STATE_SCHEMA,
        recipe: BUILD_RECIPE,
        environment,
        client: snapshot,
        extensions: clientOnly ? previous : snapshot
    };
}

export function createBuildPlan(
    saved: StateReadResult,
    environment: string,
    changes: BuildFastChanges,
    outputs: OutputStatus,
    force: boolean,
    clientOnly = false
): BuildFastPlan {
    const selectedLanes: readonly BuildLane[] = clientOnly ? ['client'] : buildLanes;
    const changed = new Set<string>();
    const reasons = new Set<string>();
    let selectedExtensions: string[] | undefined;
    const modes: Record<BuildLane, LaneMode> = { client: 'skip', extensions: 'skip' };
    for (const lane of selectedLanes) {
        const inputs = changes[lane].filter((file) => affectsLane(file, lane));
        for (const file of inputs) changed.add(file);
        if (!saved.state?.[lane] || !outputs[lane]) {
            modes[lane] = 'full';
            reasons.add(!saved.state?.[lane] ? `${lane} incremental state is missing` : `${lane} output is missing`);
        }
        if (inputs.some(isGlobalBuildInput)) {
            modes[lane] = 'full';
            reasons.add('build configuration or dependencies changed');
        } else if (inputs.length && modes[lane] !== 'full') {
            modes[lane] = 'incremental';
            if (lane === 'extensions') {
                const names = [...new Set(inputs.map((file) => file.split('/')[2]))];
                if (names.every((name) => extensionNames.has(name))) selectedExtensions = names;
                else modes.extensions = 'full';
            }
        }
    }

    const changedPaths = [...changed].sort();
    const full = (reason: string): BuildFastPlan => ({
        reason,
        changedPaths,
        client: 'full',
        extensions: clientOnly ? 'skip' : 'full'
    });
    if (force) return full('forced by --force');
    if (!saved.state) return full(saved.reason ?? 'incremental state is unavailable');
    const incompatible = incompatibility(saved.state, environment);
    if (incompatible) return full(incompatible);
    if (changed.size && !reasons.size) reasons.add(`${changed.size} input path(s) changed`);
    return {
        reason: [...reasons].join('; ') || 'inputs and outputs are up to date',
        changedPaths,
        ...modes,
        ...(selectedExtensions && { selectedExtensions })
    };
}

export function parseNullSeparatedPaths(output: Buffer): string[] {
    return output
        .toString('utf8')
        .split('\0')
        .filter(Boolean)
        .map((file) => file.replaceAll('\\', '/'));
}

export async function collectSnapshot(repoRoot: string, scopes = BUILD_SCOPES): Promise<BuildFastSnapshot> {
    const [headOutput, trackedOutput, untrackedOutput] = await Promise.all([
        runGit(repoRoot, ['rev-parse', 'HEAD']),
        runGit(repoRoot, ['diff', '--name-only', '-z', '--no-renames', 'HEAD', '--', ...scopes]),
        runGit(repoRoot, ['ls-files', '--others', '--exclude-standard', '-z', '--', ...scopes])
    ]);
    const head = headOutput.toString('utf8').trim();
    const dirtyPaths = new Set([
        ...parseNullSeparatedPaths(trackedOutput),
        ...parseNullSeparatedPaths(untrackedOutput)
    ]);
    const dirtyEntries = await mapWithConcurrency(
        [...dirtyPaths].sort(),
        MAX_CONCURRENT_FILE_OPERATIONS,
        async (filePath) => {
            return [filePath, await fingerprintFile(path.join(repoRoot, filePath))] as const;
        }
    );
    return { head, dirty: Object.fromEntries(dirtyEntries) };
}

export async function discoverChanges(root: string, saved: BuildFastState | undefined, clientOnly: boolean) {
    const changes: Record<BuildLane, string[]> = { client: [], extensions: [] };
    try {
        const snapshot = await collectSnapshot(root);
        const commits = new Map<string, string[]>();
        for (const lane of buildLanes) {
            const previous = saved?.[lane];
            if (!previous || (clientOnly && lane === 'extensions')) continue;
            const paths = commits.get(previous.head) ?? (await getCommittedPaths(root, previous.head, snapshot.head));
            commits.set(previous.head, paths);
            changes[lane] = computeChangedPaths(previous, snapshot, paths);
        }
        return { snapshot, changes };
    } catch (error) {
        console.warn(
            '[build] Git discovery failed; running a full build without updating incremental state:',
            error instanceof $.ShellError ? error.stderr.toString().trim() : String(error)
        );
        return { snapshot: undefined, changes };
    }
}

async function getCommittedPaths(repoRoot: string, savedHead: string, currentHead: string): Promise<string[]> {
    if (savedHead === currentHead) {
        return [];
    }
    const output = await runGit(repoRoot, [
        'diff',
        '--name-only',
        '-z',
        '--no-renames',
        savedHead,
        currentHead,
        '--',
        ...BUILD_SCOPES
    ]);
    return parseNullSeparatedPaths(output);
}

async function runGit(root: string, args: string[]) {
    return (await $`git ${args}`.cwd(root).quiet()).stdout;
}

async function fingerprintFile(file: string): Promise<Fingerprint> {
    try {
        return SHA256.hash(await readFile(file), 'hex');
    } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
        throw error;
    }
}

export async function readState(statePath: string): Promise<StateReadResult> {
    let value: unknown;
    try {
        value = await Bun.file(statePath).json();
    } catch (error) {
        return {
            state: undefined,
            reason:
                (error as NodeJS.ErrnoException).code === 'ENOENT'
                    ? 'incremental state is missing'
                    : 'incremental state is unreadable'
        };
    }

    if (!isBuildFastState(value)) {
        return { state: undefined, reason: 'incremental state is malformed' };
    }
    return { state: value, reason: undefined };
}

function isBuildFastState(value: unknown): value is BuildFastState {
    if (
        !isRecord(value) ||
        typeof value.schema !== 'number' ||
        typeof value.recipe !== 'number' ||
        typeof value.environment !== 'string'
    ) {
        return false;
    }
    return buildLanes.every((lane) => value[lane] === undefined || isBuildFastSnapshot(value[lane]));
}

function isBuildFastSnapshot(value: unknown): value is BuildFastSnapshot {
    return (
        isRecord(value) &&
        typeof value.head === 'string' &&
        isRecord(value.dirty) &&
        Object.values(value.dirty).every((fingerprint) => fingerprint === null || typeof fingerprint === 'string')
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGlobalBuildInput(filePath: string): boolean {
    return (
        filePath.startsWith('build/') ||
        /^(?:web|api)\/[^/]+\/build\//.test(filePath) ||
        /^(?:web|api)\/[^/]+\/(?:package|tsconfig)\.json$/.test(filePath) ||
        filePath === 'package.json' ||
        filePath === 'bun.lock' ||
        filePath === 'bunfig.toml'
    );
}

function affectsLane(filePath: string, lane: BuildLane): boolean {
    if (isGlobalBuildInput(filePath)) {
        return true;
    }
    switch (lane) {
        case 'client':
            return isClientSource(filePath);
        case 'extensions':
            return filePath.startsWith('web/extensions/');
    }
}
