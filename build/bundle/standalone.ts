/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { build, write, type BuildConfig } from 'bun';
import * as path from 'path';
import { fileHeader } from './bundle.ts';
import type { BuildTarget } from './resources.ts';
import { rewriteSourceMappingURL } from './source-map-url.ts';

/**
 * These run in special contexts (Electron preload) and must not be bundled.
 */
const desktopStandaloneFiles = [
	'vs/base/parts/sandbox/electron-browser/preload.ts',
	'vs/base/parts/sandbox/electron-browser/preload-aux.ts',
	'vs/platform/browserView/electron-browser/preload-browserView.ts',
];

export async function compileStandaloneFiles(srcDir: string, outDir: string, target: BuildTarget, minify: boolean, sourceMapBaseUrl?: string): Promise<void> {
	if (target !== 'desktop') {
		return;
	}

	console.log(`[standalone] Compiling ${desktopStandaloneFiles.length} standalone files...`);

	await buildNodeScripts({
		entrypoints: desktopStandaloneFiles.map(file => path.resolve(srcDir, file)),
		root: srcDir,
		outdir: outDir,
		external: ['*'],
		format: 'cjs',
		sourcemap: 'linked',
		minify,
	}, sourceMapBaseUrl);

	console.log(`[standalone] Done`);
}

export function compileEarlyBootstraps(entrypoints: string[], outdir: string, minify: boolean, sourceMaps: boolean, sourceMapBaseUrl?: string): Promise<void> {
	return buildNodeScripts({
		entrypoints,
		outdir,
		packages: 'external',
		// mainImpl must load after the compile cache is enabled.
		external: ['*/mainImpl.js'],
		format: 'esm',
		sourcemap: sourceMaps ? 'linked' : 'none',
		minify,
	}, sourceMapBaseUrl);
}

export async function compileLocalizedScripts(outdir: string, sourceMaps: boolean, options: Pick<BuildConfig, 'entrypoints' | 'root' | 'target' | 'plugins' | 'minify'>) {
	const { outputs, logs } = await build({
		...options,
		external: ['*.css'],
		packages: 'external',
		banner: fileHeader,
		sourcemap: sourceMaps ? 'linked' : 'none',
		inputSourcemaps: sourceMaps,
	});
	if (logs.length) {
		throw new AggregateError(logs, logs.map(log => log.message).join('\n'));
	}
	return Promise.all(outputs.map(async output => {
		const destination = path.join(outdir, output.path);
		let text = await output.text();
		if (output.kind === 'sourcemap') {
			// In-memory builds use the working directory as the source map base.
			const map = JSON.parse(text);
			map.sources = map.sources.map((source: string) => path.relative(path.dirname(destination), source).replaceAll('\\', '/'));
			text = JSON.stringify(map);
		}
		return { path: destination, text, contents: Buffer.from(text) };
	}));
}

async function buildNodeScripts(options: BuildConfig & { outdir: string }, sourceMapBaseUrl?: string): Promise<void> {
	const { outputs } = await build({ ...options, target: 'node', banner: fileHeader });
	if (sourceMapBaseUrl && options.sourcemap === 'linked') {
		// Bun's publicPath also changes the debug ID. Keep it stable across CDN mirrors.
		const baseUrl = sourceMapBaseUrl.replace(/\/$/, '');
		await Promise.all(outputs.filter(output => output.path.endsWith('.js')).map(async output =>
			write(output.path, rewriteSourceMappingURL(await output.text(), path.relative(options.outdir, output.path), baseUrl))
		));
	}
}
