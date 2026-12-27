/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/**
 * Common build script for extension scripts used in in webviews.
 */

import type esbuild from 'esbuild';
import path from 'node:path';
import { runBuild, runBundle, type RunConfig } from './esbuild-common.mts';

export async function bundleScripts(entrypoints: string[], format: 'esm' | 'iife') {
	const { outputs, logs } = await Bun.build({ entrypoints, format, target: 'browser', minify: true });
	if (logs.length) {
		throw new AggregateError(logs, 'Webview bundle diagnostics');
	}
	return outputs;
}

export function buildWebview(root: string, source: string, output: string, entries: string[], format: 'esm' | 'iife' = 'esm'): Promise<void> {
	const srcDir = path.join(root, source);
	const entryPoints = entries.map(entry => path.join(srcDir, entry));
	return runBundle({ srcDir, entryPoints, outdir: path.join(root, output) }, process.argv, async outdir => {
		const outputs = await bundleScripts(entryPoints, format);
		await Promise.all(outputs.map(file => Bun.write(path.join(outdir, file.path), file)));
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
