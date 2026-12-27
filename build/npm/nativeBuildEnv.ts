/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

/**
 * How an install root builds its native modules: the `nativeBuild` field of its `package.json`.
 * This is the one place that describes the field. For example, in the root `package.json`:
 *
 * ```json
 * "nativeBuild": {
 *   "runtime": "electron",
 *   "target": "43.8.3",
 *   "disturl": "https://electronjs.org/headers",
 *   "msBuildId": "15784459",
 *   "buildFromSource": true
 * }
 * ```
 *
 * The root `package.json` has the Electron version (read with `getElectronVersion()` of
 * `build/lib/electronVersion.ts`), `build/runtimes/package.json` the Node.js version of the server (read
 * with `getServerNodeVersion()` of `build/lib/node.ts`), and `build/package.json` has no `target`:
 * its native modules are built for the Node.js that runs the install. An Electron or Node.js
 * update changes `target`, `msBuildId` and the checksums in `build/checksums/`.
 */
export interface NativeBuildConfig {
	readonly modules?: readonly string[];
	/** The runtime that the native modules run in (`npm_config_runtime`). */
	readonly runtime: 'electron' | 'node';
	/** The version of the runtime, without a `v` prefix (`npm_config_target`). */
	readonly target?: string;
	/** Where node-gyp downloads the headers of the runtime from (`npm_config_disturl`). */
	readonly disturl: string;
	/**
	 * The build of the runtime in Microsoft's internal feeds (`npm_config_ms_build_id`): product
	 * builds download Electron and the server's Node.js of this build.
	 */
	readonly msBuildId?: string;
	/** Build native modules from source instead of downloading prebuilt binaries (`npm_config_build_from_source`). */
	readonly buildFromSource?: boolean;
	/**
	 * Use `process.config` for node-gyp (`npm_config_force_process_config`), for roots that build
	 * for Node.js. Only applies on macOS, where it gives node-gyp the clang settings it needs; keep
	 * the version check in preinstall.ts in sync with this, because `process.config` only has them
	 * since https://github.com/nodejs/node/commit/6e0a2bb54c5bbeff0e9e33e1a0c683ed980a8a0f.
	 */
	readonly forceProcessConfig?: boolean;
}

const nativeBuildFields: Readonly<Record<keyof NativeBuildConfig, 'string' | 'boolean' | 'array'>> = {
	modules: 'array',
	runtime: 'string',
	target: 'string',
	disturl: 'string',
	msBuildId: 'string',
	buildFromSource: 'boolean',
	forceProcessConfig: 'boolean',
};

/**
 * Reads the `nativeBuild` field of the `package.json` in `rootDir`, or `undefined` when it has
 * none. Throws when the field is not a valid {@link NativeBuildConfig}.
 */
export function readNativeBuildConfig(rootDir: string): NativeBuildConfig | undefined {
	const file = path.join(rootDir, 'package.json');
	const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8')).nativeBuild;
	if (value === undefined) {
		return undefined;
	}
	const fail = (message: string) => new Error(`Invalid nativeBuild field in ${file}: ${message}. See NativeBuildConfig in build/npm/nativeBuildEnv.ts.`);
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw fail('expected an object');
	}
	for (const [key, fieldValue] of Object.entries(value)) {
		const type = Object.hasOwn(nativeBuildFields, key) ? nativeBuildFields[key as keyof NativeBuildConfig] : undefined;
		if (type === 'array' && Array.isArray(fieldValue) && fieldValue.every(name => typeof name === 'string')) {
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
	return config;
}

/** Undefined values clear inherited settings when switching install roots. */
export function getNativeBuildEnv(config?: NativeBuildConfig): NodeJS.ProcessEnv {
	return {
		npm_config_disturl: config?.disturl,
		npm_config_target: config?.target,
		npm_config_ms_build_id: config?.msBuildId,
		npm_config_runtime: config?.runtime,
		npm_config_build_from_source: config?.buildFromSource?.toString(),
		npm_config_force_process_config: config?.forceProcessConfig && process.platform === 'darwin' ? 'true' : undefined,
	};
}

/**
 * Headers that the root `preinstall` copies over the downloaded Electron headers, to work around
 * upstream issues (see `installHeaders` in `build/npm/preinstall.ts`).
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
	const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).devDependencies?.['node-gyp'];
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		throw new Error('package.json must pin node-gyp for native setup.');
	}
	return ['x', '--bun', `node-gyp@${version}`];
}
