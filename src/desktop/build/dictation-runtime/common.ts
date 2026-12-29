/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Repo-root `package.json`, the source of truth for the pinned SDK version. */
const ROOT_PACKAGE_JSON = path.join(THIS_DIR, '../../../../package.json');

export const SDK_PACKAGE_NAME = 'foundry-local-sdk';

/** Resolve the SDK root through its ESM-only exported entry point. */
export function resolveSdkPackageRoot(): string {
    return path.resolve(path.dirname(fileURLToPath(import.meta.resolve(SDK_PACKAGE_NAME))), '..');
}

const RUNTIME_ID = 'foundry-local';

interface IRootPackageJson {
    readonly dependencies?: Readonly<Record<string, string>>;
}

let _versionCache: string | undefined;

/**
 * The exact pinned `foundry-local-sdk` version from the repo-root
 * `package.json`. Rejects `^`/`~` ranges — a range would let the build resolve
 * a different version than the runtime types were compiled against, and the
 * pinned CDN payload would then diverge across runs.
 */
export function getRuntimeVersion(): string {
    if (_versionCache) {
        return _versionCache;
    }
    const json = JSON.parse(fs.readFileSync(ROOT_PACKAGE_JSON, 'utf8')) as IRootPackageJson;
    const version = json.dependencies?.[SDK_PACKAGE_NAME];
    if (!version) {
        throw new Error(`Expected a '${SDK_PACKAGE_NAME}' entry in ${ROOT_PACKAGE_JSON} dependencies.`);
    }
    if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
        throw new Error(
            `Refusing to use ${SDK_PACKAGE_NAME}@${version} from ${ROOT_PACKAGE_JSON}: must be an exact version (no ^ or ~ ranges).`
        );
    }
    _versionCache = version;
    return version;
}

/** Strict subset of VS Code build platforms the dictation runtime can target. */
export type VscodeBuildPlatform = 'darwin' | 'linux' | 'win32';

/** Runtime whitelist mirroring `VscodeBuildPlatform`, for CLI guards. */
export const KNOWN_VSCODE_PLATFORMS: ReadonlySet<string> = new Set<VscodeBuildPlatform>(['darwin', 'linux', 'win32']);

/**
 * The set of `<platform>-<arch>` targets Foundry Local ships a native runtime
 * for. Mirrors `FOUNDRY_LOCAL_SUPPORTED_PLATFORMS` in
 * `src/platform/src/localTranscription/node/foundryLocalRuntime.ts` and the
 * `SUPPORTED_TARGETS` runtime gate — keep the three in sync.
 */
export const SUPPORTED_TARGETS: ReadonlySet<string> = new Set([
    'darwin-arm64',
    'linux-x64',
    'linux-arm64',
    'win32-x64',
    'win32-arm64'
]);

export function getPinnedRuntimeIntegrityByTarget(): Readonly<Record<string, string>> {
    const entries: Readonly<Record<string, string>> = {
        'darwin-arm64': '72389a3348277154f741215aa3b9dff5241bae68b5d76792ea0334dc25f14859',
        'linux-arm64': '8b301d765e7a4f9eedec9a17f78893f2b0656b3f63a0967fef8c97a8866e8c74',
        'linux-x64': '7a859e6b70bab6a24b9e5d4423ce106281684d548602228921a6bc2a0810b465',
        'win32-arm64': '8eb466ae6156df25b0e22bc9849e10da57a7ce77726a35614f44c339476d7b2a',
        'win32-x64': '09da074781d68e6eee7c3a7d2067872e733e18fd5e1542fa09ca363b67a27bbf'
    };
    if (
        getRuntimeVersion() !== '2.2.1' ||
        Object.keys(entries).length !== SUPPORTED_TARGETS.size ||
        [...SUPPORTED_TARGETS].some((target) => !/^[a-f0-9]{64}$/.test(entries[target]))
    ) {
        throw new Error('Invalid or outdated dictation runtime checksums');
    }
    return entries;
}

// Both macOS slices must have identical metadata in a Universal build.
export function shouldStampRuntime(platform: string, arch: string): boolean {
    return SUPPORTED_TARGETS.has(`${platform}-${arch}`) || (platform === 'darwin' && arch === 'x64');
}

export function buildCdnUrlTemplate(version: string): string {
    return `https://main.vscode-cdn.net/dictation-runtime/${RUNTIME_ID}/${version}/{target}.tgz`;
}

/** Streams `filePath` into a sha256 hasher without buffering the whole file. */
export function sha256OfFile(filePath: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

/** Parses `--key=value` CLI flags into a Map. */
export function parseFlags(argv: readonly string[]): Map<string, string> {
    const flags = new Map<string, string>();
    for (const arg of argv) {
        const m = /^--([a-zA-Z-]+)=(.+)$/.exec(arg);
        if (m) {
            flags.set(m[1], m[2]);
        }
    }
    return flags;
}

/**
 * The `product.dictationRuntime` entry, written by `produce.ts` and read by the
 * desktop packager. Shape matches `IDictationRuntimeProductConfig` in
 * `src/core/src/common/product.ts`.
 */
export interface IDictationRuntimeResult {
    readonly version: string;
    readonly urlTemplate: string;
    readonly integrityByTarget: Readonly<Record<string, string>>;
}

export function readDictationRuntimeResults(): IDictationRuntimeResult | undefined {
    const filePath = process.env.DICTATION_RUNTIME_RESULTS_FILE;
    if (!filePath || !fs.existsSync(filePath)) {
        return undefined;
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    if (typeof parsed !== 'object' || parsed === null) {
        throw new Error(`DICTATION_RUNTIME_RESULTS_FILE at ${filePath} is not a JSON object`);
    }
    const result = parsed as Partial<IDictationRuntimeResult>;
    if (
        typeof result.version !== 'string' ||
        typeof result.urlTemplate !== 'string' ||
        typeof result.integrityByTarget !== 'object' ||
        result.integrityByTarget === null
    ) {
        throw new Error(`DICTATION_RUNTIME_RESULTS_FILE at ${filePath} has no runtime integrity data.`);
    }
    return result as IDictationRuntimeResult;
}
