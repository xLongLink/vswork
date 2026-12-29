/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

export interface NativeBuildConfig {
    readonly modules?: readonly string[];
    /** The runtime that the native modules run in (`npm_config_runtime`). */
    readonly runtime: 'electron' | 'node';
    /** The version of the runtime, without a `v` prefix (`npm_config_target`). */
    readonly target?: string;
    /** Where node-gyp downloads the headers of the runtime from (`npm_config_disturl`). */
    readonly disturl: string;
    /** Build native modules from source instead of downloading prebuilt binaries (`npm_config_build_from_source`). */
    readonly buildFromSource?: boolean;
    /** Give node-gyp the Clang settings from `process.config` for macOS server builds. */
    readonly forceProcessConfig?: boolean;
}

const nativeBuildFields: Readonly<Record<keyof NativeBuildConfig, 'string' | 'boolean' | 'array'>> = {
    modules: 'array',
    runtime: 'string',
    target: 'string',
    disturl: 'string',
    buildFromSource: 'boolean',
    forceProcessConfig: 'boolean'
};

/**
 * Reads the `nativeBuild` field of the `package.json` in `rootDir`, or `undefined` when it has
 * none. Throws when the field is not a valid {@link NativeBuildConfig}.
 */
export function readNativeBuildConfig(rootDir: string): NativeBuildConfig | undefined {
    const file = path.join(rootDir, 'package.json');
    const { nativeBuild: value, devDependencies } = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        nativeBuild?: unknown;
        devDependencies?: Record<string, unknown>;
    };
    if (value === undefined) {
        return undefined;
    }
    const fail = (message: string) =>
        new Error(
            `Invalid nativeBuild field in ${file}: ${message}. See NativeBuildConfig in build/setup/nativeBuildEnv.ts.`
        );
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw fail('expected an object');
    }
    for (const [key, fieldValue] of Object.entries(value)) {
        const type = Object.hasOwn(nativeBuildFields, key)
            ? nativeBuildFields[key as keyof NativeBuildConfig]
            : undefined;
        if (type === 'array' && Array.isArray(fieldValue) && fieldValue.every((name) => typeof name === 'string')) {
            continue;
        }
        if (!type) {
            throw fail(`unknown property "${key}"`);
        }
        if (typeof fieldValue !== type) {
            throw fail(`"${key}" must be a ${type}`);
        }
    }
    const config = value as NativeBuildConfig;
    if (config.runtime !== 'electron' && config.runtime !== 'node') {
        throw fail('"runtime" must be "electron" or "node"');
    }
    if (config.disturl === undefined) {
        throw fail('"disturl" is required');
    }
    if (config.runtime === 'electron') {
        const target = devDependencies?.electron;
        if (config.target !== undefined || typeof target !== 'string' || !/^\d+\.\d+\.\d+$/.test(target)) {
            throw fail('pin Electron only in devDependencies.electron');
        }
        return { ...config, target };
    }
    return config;
}

/** Undefined values clear inherited settings when switching install roots. */
export function getNativeBuildEnv(config?: NativeBuildConfig): NodeJS.ProcessEnv {
    return {
        npm_config_disturl: config?.disturl,
        npm_config_target: config?.target,
        npm_config_runtime: config?.runtime,
        npm_config_build_from_source: config?.buildFromSource?.toString(),
        npm_config_force_process_config:
            config?.forceProcessConfig && process.platform === 'darwin' ? 'true' : undefined
    };
}

/**
 * Headers that the root `preinstall` copies over the downloaded Electron headers, to work around
 * upstream issues (see `installHeaders` in `build/setup/preinstall.ts`).
 */
export const headerOverlayDir = path.join(import.meta.dirname, 'headers');

export function nodeGypArgs(root: string): string[] {
    const local = path.join(root, 'node_modules/node-gyp/bin/node-gyp.js');
    if (fs.existsSync(local)) {
        return [local];
    }
    if (process.env.npm_config_node_gyp) {
        return [process.env.npm_config_node_gyp];
    }
    // The cloud sandbox prepares headers before the first workspace install.
    const { devDependencies } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
        devDependencies?: Record<string, unknown>;
    };
    const version = devDependencies?.['node-gyp'];
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error('package.json must pin node-gyp for native setup.');
    }
    return ['x', '--bun', `node-gyp@${version}`];
}
