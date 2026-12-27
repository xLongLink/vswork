/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { existsSync } from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';
import { BuildLifecycle } from '../../build/lib/buildEvents.ts';
import { watchBuild } from '../../build/lib/watchBuild.ts';

export interface RunConfig {
	readonly srcDir: string;
	readonly outdir: string;
	readonly entryPoints: esbuild.BuildOptions['entryPoints'];
	readonly additionalOptions?: Partial<esbuild.BuildOptions>;
	readonly additionalWatchPaths?: readonly string[];
	readonly beforeBuild?: () => Promise<unknown> | unknown;
}

/**
 * Returns the folder of an installed package, found like Node.js does from `fromDir`. bun can
 * hoist an extension's dependency to a parent folder's `node_modules`.
 */
export function resolvePackageDirectory(fromDir: string, packageName: string): string {
	for (let dir = path.resolve(fromDir); ; dir = path.dirname(dir)) {
		const candidate = path.join(dir, 'node_modules', packageName);
		if (existsSync(path.join(candidate, 'package.json'))) {
			return candidate;
		}
		if (path.dirname(dir) === dir) {
			throw new Error(`Cannot find package ${packageName} from ${fromDir}`);
		}
	}
}

// `esbuild.stop()` shuts down the single esbuild service shared by all concurrent builds, so we
// must only call it once no builds are in flight. Otherwise a finishing build would tear down the
// service while a sibling build (e.g. running in the same `Promise.all`) is still using it.
const buildLifecycle = new BuildLifecycle(undefined, () => esbuild.stop());

async function buildOnce(
	options: esbuild.BuildOptions,
	beforeBuild?: () => Promise<unknown> | unknown,
	didBuild?: () => Promise<unknown> | unknown,
): Promise<esbuild.BuildResult> {
	const complete = buildLifecycle.start();
	let failed = false;
	try {
		await beforeBuild?.();
		const result = await esbuild.build(options);
		await didBuild?.();
		return result;
	} catch (error) {
		failed = true;
		throw error;
	} finally {
		complete(failed);
	}
}

/**
 * Shared build/watch runner for extension esbuild scripts.
 */
export async function runBuild(
	config: RunConfig,
	baseOptions: esbuild.BuildOptions,
	args: string[],
	didBuild?: (outDir: string) => unknown,
): Promise<void> {
	let outdir = config.outdir;
	const outputRootIndex = args.indexOf('--outputRoot');
	if (outputRootIndex >= 0) {
		const outputRoot = args[outputRootIndex + 1];
		const outputDirName = path.basename(outdir);
		outdir = path.join(outputRoot, outputDirName);
	}

	const resolvedOptions: esbuild.BuildOptions = {
		...baseOptions,
		entryPoints: config.entryPoints,
		outdir,
		...(config.additionalOptions || {}),
	};

	const build = async () => {
		await buildOnce(resolvedOptions, config.beforeBuild, () => didBuild?.(outdir));
	};
	if (args.includes('--watch')) {
		const source = path.resolve(config.srcDir);
		const output = path.resolve(resolvedOptions.outdir ?? outdir);
		await watchBuild(source, build, (file, root) => {
			if (file === output || file.startsWith(output + path.sep)) {
				return false;
			}
			return root !== source || !path.relative(root, file).split(path.sep).some(part => part === 'dist' || part === 'out');
		}, config.additionalWatchPaths);
	} else {
		try {
			await build();
		} catch (error) {
			console.error(error);
			process.exitCode = 1;
		}
	}
}
