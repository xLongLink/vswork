/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import cp from 'child_process';
import { globSync } from 'node:fs';
import path from 'path';
import fancyLog from 'fancy-log';
import ansiColors from 'ansi-colors';
import { spawnTsgo } from './tsgo.ts';
import { watchBuild } from './watchBuild.ts';

const root = path.resolve(import.meta.dirname, '../..');
const extensionsPath = path.join(root, 'src/extensions');

export function getBuildRootsForExtension(extensionPath: string): string[] {
	if (['css-language-features', 'html-language-features', 'json-language-features'].includes(path.basename(extensionPath))) {
		return [path.join(extensionPath, 'client'), path.join(extensionPath, 'server')];
	}
	return [extensionPath];
}

export async function buildWebExtensions(watch: boolean) {
	const scripts = globSync('**/esbuild.browser.mts', { cwd: extensionsPath, exclude: ['**/node_modules/**'] })
		.sort().map(file => ({ script: path.join(extensionsPath, file) }));
	const roots = scripts.flatMap(({ script }) => getBuildRootsForExtension(path.dirname(script)));
	await Promise.all([
		esbuildExtensions('packaging web extension (esbuild)', watch, scripts),
		...roots.map(dir => spawnTsgo(path.join(dir, 'tsconfig.browser.json'), { taskName: 'typechecking extension (tsgo)', noEmit: true }))
	]);
}

if (import.meta.main) {
	buildWebExtensions(process.argv.includes('--watch')).catch(error => {
		console.error(error);
		process.exit(1);
	});
}

export async function esbuildExtensions(taskName: string, isWatch: boolean, scripts: { script: string; outputRoot?: string; cwd?: string }[]): Promise<void> {
	let slowest = '';
	let elapsed = -1;
	const tasks = scripts.map(({ script, outputRoot, cwd }) => {
		return new Promise<void>((resolve, reject) => {
			const start = Date.now();
			const args = [script];
			if (isWatch) {
				args.push('--watch');
			}
			if (outputRoot) {
				args.push('--outputRoot', outputRoot);
			}
			const proc = cp.execFile(process.argv[0], args, { cwd }, (error, _stdout, stderr) => {
				if (error) {
					return reject(error);
				}
				if (stderr) {
					fancyLog.error(stderr);
				}
				const duration = Date.now() - start;
				if (duration > elapsed) {
					elapsed = duration;
					slowest = path.relative(root, script);
				}
				resolve();
			});

			proc.stdout!.on('data', (data) => {
				fancyLog(`${ansiColors.green(taskName)}: ${data.toString('utf8')}`);
			});
		});
	});

	await Promise.all(tasks);
	if (scripts.length === 1) {
		fancyLog(`${taskName}: ${slowest} (${elapsed}ms)`);
	} else if (slowest) {
		fancyLog(`${taskName}: ${scripts.length} scripts, slowest: ${slowest} (${elapsed}ms)`);
	}
}


// Additional projects to run esbuild on. These typically build code for webviews
const esbuildMediaScripts: { script: string; tsconfig: string }[] = [
	{ script: 'ipynb/esbuild.notebook.mts', tsconfig: 'ipynb/notebook-src/tsconfig.json' },
	{ script: 'markdown-language-features/esbuild.notebook.mts', tsconfig: 'markdown-language-features/notebook/tsconfig.json' },
	{ script: 'markdown-language-features/esbuild.webview.mts', tsconfig: 'markdown-language-features/preview-src/tsconfig.json' },
	{ script: 'markdown-language-features/esbuild.markdownEditor.mts', tsconfig: 'markdown-language-features/markdown-editor-src/tsconfig.json' },
	{ script: 'markdown-math/esbuild.notebook.mts', tsconfig: 'markdown-math/notebook/tsconfig.json' },
	{ script: 'mermaid-markdown-features/esbuild.webview.mts', tsconfig: 'mermaid-markdown-features/preview-src/tsconfig.json' },
	{ script: 'notebook-renderers/esbuild.notebook.mts', tsconfig: 'notebook-renderers/tsconfig.json' },
	{ script: 'pdf-preview/esbuild.webview.mts', tsconfig: 'pdf-preview/preview-src/tsconfig.json' },
	{ script: 'simple-browser/esbuild.webview.mts', tsconfig: 'simple-browser/preview-src/tsconfig.json' },
];

export function buildExtensionMedia(isWatch: boolean, outputRoot?: string): Promise<void> {
	const esbuildTask = esbuildExtensions('extension media', isWatch, esbuildMediaScripts.map(({ script }) => ({
		script: path.join(extensionsPath, script),
		outputRoot: outputRoot ? path.join(root, outputRoot, path.dirname(script)) : undefined
	})));

	const typeCheckTasks = esbuildMediaScripts.map(({ tsconfig }) => {
		const tsconfigPath = path.join(extensionsPath, tsconfig);
		const config = { taskName: 'typechecking extension media (tsgo)', noEmit: true, quiet: !isWatch };
		if (!isWatch) {
			return spawnTsgo(tsconfigPath, config);
		} else {
			return watchBuild(path.dirname(tsconfigPath), () => spawnTsgo(tsconfigPath, config),
				file => file === tsconfigPath || (/\.tsx?$/.test(file) && !/[\\/](node_modules|out|dist)[\\/]/.test(path.relative(path.dirname(tsconfigPath), file))));
		}
	});

	return Promise.all([esbuildTask, ...typeCheckTasks]).then(() => undefined);
}
