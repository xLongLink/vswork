/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { spawn } from 'bun';

import { getGitCommitDate } from '../web/core/build/date.ts';
import { clientOutput, componentPath, moduleRoots } from '../web/core/build/layout.ts';
import { applyIncrementalClientChanges } from '../web/core/build/transpile.ts';
import { collectSnapshot, createBuildFastState, createBuildPlan, discoverChanges, readState } from './incremental.ts';
import { createBuildFastPrerequisites } from './prepareClient.ts';

export async function runBuildFast(root: string, force: boolean, clientOnly = false) {
    const dir = path.join(root, '.build/build-fast');
    mkdirSync(dir, { recursive: true });
    const lock = path.join(dir, 'lock');
    acquireLock(lock);
    try {
        await build(root, path.join(dir, 'state.json'), force, clientOnly);
    } finally {
        rmSync(lock, { force: true });
    }
}

async function build(root: string, statePath: string, force: boolean, clientOnly: boolean) {
    const start = Date.now();
    const environment = `platform=${process.platform};arch=${process.arch};bun=${Bun.version}`;
    const saved = await readState(statePath);
    const { snapshot, changes } = await discoverChanges(root, saved.state, clientOnly);
    const plan = createBuildPlan(
        snapshot ? saved : { state: undefined, reason: 'Git discovery failed' },
        environment,
        changes,
        outputStatus(root),
        force,
        clientOnly
    );
    console.log(`[build] discovery: ${Date.now() - start}ms (${plan.reason})`);
    console.log(`[build] client=${plan.client}, extensions=${plan.extensions}`);

    const work = plan.client !== 'skip' || plan.extensions !== 'skip';
    if (
        !work &&
        snapshot &&
        saved.state?.client?.head === snapshot.head &&
        (clientOnly || saved.state.extensions?.head === snapshot.head)
    )
        return;

    if (work) rmSync(statePath, { force: true });
    const { tasks, clientChangedPaths, generatedFiles } = createBuildFastPrerequisites(
        plan.client === 'full',
        plan.changedPaths
    );
    if (tasks.length) {
        await runCommand(root, ['build/prepareClient.ts', ...tasks], 'prerequisites');
        if (snapshot && generatedFiles.length) {
            const generated = await collectSnapshot(root, generatedFiles);
            for (const file of generatedFiles) delete snapshot.dirty[file];
            Object.assign(snapshot.dirty, generated.dirty);
        }
    }

    const builds: Promise<void>[] = [];
    if (plan.client === 'full') {
        builds.push(runCommand(root, ['web/core/build/components.ts'], 'client'));
    } else if (plan.client === 'incremental') {
        builds.push(runTimed('client', () => applyIncrementalClientChanges(root, clientOutput, clientChangedPaths)));
    }
    if (plan.extensions !== 'skip') {
        const args = ['web/extensions/build/compile.mts', 'transpile'];
        if (plan.selectedExtensions) {
            args.push('--extensions', plan.selectedExtensions.join(','));
        }
        builds.push(runCommand(root, args, 'extensions'));
    }
    // Keep the build lock until both processes finish, even when one fails.
    for (const result of await Promise.allSettled(builds)) {
        if (result.status === 'rejected') throw result.reason;
    }

    const outputs = outputStatus(root);
    if (!outputs.client)
        throw new Error('Client build completed without producing .build/out/main.js or workspace outputs.');
    if (!clientOnly && !outputs.extensions)
        throw new Error('Extension build completed without producing the expected configuration-editing output.');
    if (!snapshot) return;
    if (saved.state?.client?.head !== snapshot.head) {
        writeFileSync(path.join(root, clientOutput, 'date'), getGitCommitDate());
    }
    // Save the inputs seen before compilation so concurrent edits remain pending.
    const state = createBuildFastState(saved.state, environment, snapshot, clientOnly);
    const temp = `${statePath}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(state));
    renameSync(temp, statePath);
}

function outputStatus(root: string) {
    const exists = (file: string) => existsSync(path.join(root, file));
    return {
        client:
            exists(`${clientOutput}/main.js`) &&
            [...moduleRoots.keys()].every(
                (name) => exists(`${componentPath(name)}/dist`) || !exists(`${componentPath(name)}/package.json`)
            ),
        extensions: exists('web/extensions/configuration-editing/out/configurationEditingMain.js')
    };
}

function acquireLock(lock: string) {
    try {
        writeFileSync(lock, String(process.pid), { flag: 'wx' });
        return;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const owner = Number(readFileSync(lock, 'utf8'));
    const stale = new Error(`A stale build lock exists at ${lock}. Remove it after confirming no build is running.`);
    if (Number.isSafeInteger(owner) && owner > 0) {
        try {
            process.kill(owner, 0);
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
            throw stale;
        }
        throw new Error(`Another build-fast process is already running (PID ${owner}).`);
    }
    if (Date.now() - statSync(lock).mtimeMs < 30_000) {
        throw new Error('Another build-fast process is acquiring the build lock.');
    }
    throw stale;
}

async function runCommand(cwd: string, args: readonly string[], label: string): Promise<void> {
    return runTimed(label, async () => {
        const code = await spawn([process.execPath, ...args], { cwd, stdio: ['inherit', 'inherit', 'inherit'] }).exited;
        if (code !== 0) {
            throw new Error(`${label} build failed with exit code ${code}`);
        }
    });
}

async function runTimed(label: string, task: () => Promise<void>): Promise<void> {
    const start = Date.now();
    await task();
    console.log(`[build] ${label}: ${Date.now() - start}ms`);
}

if (import.meta.main) {
    const { values } = parseArgs({
        options: { force: { type: 'boolean' }, 'client-only': { type: 'boolean' }, help: { type: 'boolean' } }
    });
    if (values.help) {
        console.log('bun run build [--client-only] [--force]');
    } else {
        const start = Date.now();
        await runBuildFast(path.dirname(import.meta.dirname), !!values.force, values['client-only']);
        console.log(`[build] total: ${Date.now() - start}ms`);
    }
}
