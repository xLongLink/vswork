/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { build, write } from 'bun';
import * as path from 'path';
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

	const banner = `/*!--------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/`;

	const { outputs } = await build({
		entrypoints: desktopStandaloneFiles.map(file => path.resolve(srcDir, file)),
		root: srcDir,
		outdir: outDir,
		external: ['*'],
		format: 'cjs',
		target: 'node',
		sourcemap: 'linked',
		minify,
		banner,
	});
	if (sourceMapBaseUrl) {
		// Bun's publicPath also changes the debug ID. Keep it stable across CDN mirrors.
		const baseUrl = sourceMapBaseUrl.replace(/\/$/, '');
		await Promise.all(outputs.filter(output => output.path.endsWith('.js')).map(async output =>
			write(output.path, rewriteSourceMappingURL(await output.text(), path.relative(outDir, output.path), baseUrl))
		));
	}

	console.log(`[standalone] Done`);
}
