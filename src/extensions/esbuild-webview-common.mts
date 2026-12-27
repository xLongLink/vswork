/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Common build script for extension scripts used in in webviews.
 */

import type { BuildConfig } from 'bun';
import type esbuild from 'esbuild';
import path from 'node:path';
import { runBuild, runBundle, type RunConfig } from './esbuild-common.mts';

type WebviewOptions = Pick<BuildConfig, 'format' | 'external' | 'plugins' | 'loader' | 'files' | 'splitting'>;

export async function bundleScripts(entrypoints: string[], options: WebviewOptions) {
	const { outputs, logs } = await Bun.build({ entrypoints, target: 'browser', minify: true, naming: '[name].[ext]', ...options });
	if (logs.length) {
		throw new AggregateError(logs, 'Webview bundle diagnostics');
	}
	return outputs;
}

export function buildWebview(root: string, source: string, output: string, entries: string[], options: WebviewOptions = {}, didBuild?: (outdir: string) => void): Promise<void> {
	const srcDir = path.join(root, source);
	const entryPoints = entries.map(entry => path.resolve(srcDir, entry));
	return runBundle({ srcDir, entryPoints, outdir: path.join(root, output) }, process.argv, async outdir => {
		const outputs = await bundleScripts(entryPoints, options);
		await Promise.all(outputs.map(file => Bun.write(path.join(outdir, file.path), file)));
		await didBuild?.(outdir);
	});
}

const baseOptions: esbuild.BuildOptions = {
	bundle: true,
	minify: true,
	sourcemap: false,
	format: 'esm' as const,
	platform: 'browser' as const,
	target: ['es2024'],
	logOverride: {
		'import-is-undefined': 'error',
	},
};

export async function run(
	config: RunConfig,
	args: string[],
	didBuild?: (outDir: string) => unknown
): Promise<void> {
	return runBuild(config, baseOptions, args, didBuild);
}
