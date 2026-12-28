/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { getGitCommitDate } from '../lib/date.ts';
import { watchBuild } from '../lib/watchBuild.ts';
import { runtimePath } from './layout.ts';
import { applyIncrementalClientChanges, clientFiles, copyFile, getOutputRelativePath, mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, transpileFiles } from './transpile.ts';

export async function emit(outDir: string, excludeTests: boolean, components?: string[]) {
	const start = Date.now();
	const { sources, resources } = clientFiles(excludeTests ? ['**/test/**'] : [], path.resolve('src'), components);
	const scanned = Date.now();
	const output = (file: string) => path.join(outDir, runtimePath(getOutputRelativePath(path.relative('src', file).replaceAll('\\', '/'))));
	await transpileFiles('src', outDir, sources);
	const emitted = Date.now();
	// Checked-in JavaScript takes precedence over generated files.
	await mapWithConcurrency(resources, MAX_CONCURRENT_FILE_OPERATIONS, file => copyFile(file, output(file)));
	console.log(`[client] scan: ${scanned - start}ms, ${sources.length} sources: ${emitted - scanned}ms, ${resources.length} resources: ${Date.now() - emitted}ms`);
}

export async function transpileClient(outDir: string, excludeTests = false) {
	const start = Date.now();
	await rm(outDir, { recursive: true, force: true });
	await mkdir(outDir, { recursive: true });
	await writeFile(path.join(outDir, 'date'), getGitCommitDate());
	await emit(outDir, excludeTests);
	console.log(`[client] src → ${outDir} in ${Date.now() - start}ms`);
}

async function watch() {
	const root = process.cwd();
	console.log('Starting transpilation...');
	await rm('out', { recursive: true, force: true });
	await mkdir('out', { recursive: true });
	await watchBuild(path.join(root, 'src'), async changes => {
		const start = Date.now();
		try {
			if (changes.length) {
				console.log('Starting transpilation...');
				await applyIncrementalClientChanges(root, 'out', changes.map(file => path.relative(root, file).split(path.sep).join('/')));
			} else {
				await emit('out', false);
			}
			console.log(`Finished transpilation with 0 errors after ${Date.now() - start} ms`);
		} catch (error) {
			console.log(`Finished transpilation with 1 errors after ${Date.now() - start} ms`);
			throw error;
		}
	});
}

if (import.meta.main) {
	const { values } = parseArgs({ options: {
		watch: { type: 'boolean' },
		'exclude-tests': { type: 'boolean' }
	} });
	if (values.watch) {
		await watch();
	} else {
		await transpileClient('out', values['exclude-tests']);
	}
}
