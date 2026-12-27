/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { BuildConfig } from 'bun';
import { BuildLifecycle } from '../../build/lib/buildEvents.ts';
import { watchBuild } from '../../build/lib/watchBuild.ts';

export interface RunConfig {
	readonly srcDir: string;
	readonly outdir: string;
	readonly entryPoints: string[] | Record<string, string>;
	readonly additionalOptions?: Pick<BuildConfig, 'plugins' | 'tsconfig' | 'loader' | 'external'>;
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

const buildLifecycle = new BuildLifecycle();

export function runBuild(
	config: RunConfig,
	baseOptions: Omit<BuildConfig, 'entrypoints'>,
	args: string[],
	didBuild?: (outDir: string) => unknown,
): Promise<void> {
	return runBundle(config, args, async outdir => {
		const entries = Array.isArray(config.entryPoints)
			? config.entryPoints.map(file => [path.parse(file).name, file])
			: Object.entries(config.entryPoints);
		await Promise.all(entries.map(async ([name, file]) => {
			const { logs } = await Bun.build({
				...baseOptions, ...config.additionalOptions,
				plugins: [...baseOptions.plugins ?? [], ...config.additionalOptions?.plugins ?? []],
				entrypoints: [file], outdir, naming: { entry: `${name}.js` },
			});
			if (logs.length) {
				throw new AggregateError(logs, 'Extension bundle diagnostics');
			}
		}));
		await didBuild?.(outdir);
	});
}

export async function runBundle(config: RunConfig, args: string[], bundle: (outdir: string) => Promise<void>): Promise<void> {
	const index = args.indexOf('--outputRoot');
	const outdir = index < 0 ? config.outdir : path.join(args[index + 1], path.basename(config.outdir));
	const build = async () => {
		const complete = buildLifecycle.start();
		try {
			await config.beforeBuild?.();
			await bundle(outdir);
		} catch (error) {
			complete(true);
			throw error;
		}
		complete();
	};
	if (args.includes('--watch')) {
		const source = path.resolve(config.srcDir);
		const output = path.resolve(outdir);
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
