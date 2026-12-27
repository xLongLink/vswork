/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs/promises';
import { globSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { writeExtensionPointNames } from '../lib/extractExtensionPoints.ts';
import { MonacoGenerator } from '../lib/monacoGenerator.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { createTransform } from '../lib/tsb/esbuild.ts';
import { readTsConfig } from '../lib/tsconfigUtils.ts';
import { spawnTsgo } from '../lib/tsgo.ts';
import { buildExtensions } from './extensions.ts';
import { getOutputRelativePath, mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, needsBomAdded, UTF8_BOM } from './transpile.ts';

const project = path.resolve('src/tsconfig.json');

async function emitClient() {
	const transform = createTransform(readTsConfig(project).options, false);
	const files = globSync('**/*', {
		cwd: 'src',
		withFileTypes: true,
		exclude: ['cli/**', 'extensions/**', 'resources/**', '**/node_modules/**', '**/*.d.ts', '**/*.tsbuildinfo']
	});
	await mapWithConcurrency(files, MAX_CONCURRENT_FILE_OPERATIONS, async file => {
		const source = path.resolve(file.parentPath, file.name);
		if (file.isDirectory() || (file.isSymbolicLink() && (await fs.stat(source)).isDirectory())) {
			return;
		}
		const destination = path.join('out', getOutputRelativePath(path.relative('src', source)));
		await fs.mkdir(path.dirname(destination), { recursive: true });
		let contents = await fs.readFile(source);
		// Preserve UTF-8 markers only on encoding test fixtures.
		if (contents.subarray(0, 3).equals(UTF8_BOM)) {
			contents = contents.subarray(3);
		}
		if (needsBomAdded(source)) {
			contents = Buffer.concat([UTF8_BOM, contents]);
		}
		if (source.endsWith('.ts')) {
			const result = await transform(source, contents);
			return fs.writeFile(destination, result.code);
		}
		if (source.endsWith('.js') && !source.includes('fixtures')) {
			contents = Buffer.concat([contents, Buffer.from(`\n//# sourceURL=${pathToFileURL(source)}`)]);
		}
		await fs.writeFile(destination, contents);
	});
}

export async function compileClient() {
	if (os.totalmem() < 4_000_000_000) {
		throw new Error('compilation requires 4GB of RAM');
	}
	await fs.rm('out', { recursive: true, force: true, maxRetries: 5 });
	copyCodicons();
	writeApiProposalNames();
	writeExtensionPointNames();
	new MonacoGenerator(false).execute();
	await Promise.all([emitClient(), spawnTsgo(project, { taskName: 'compile-src', noEmit: true })]);
}

export const checkMonaco = () => spawnTsgo(path.resolve('src/tsconfig.monaco.json'), { taskName: 'monaco', noEmit: true });

if (import.meta.main) {
	Promise.all([compileClient(), checkMonaco(), buildExtensions('compile')]).catch(error => {
		console.error(error);
		process.exitCode = 1;
	});
}
