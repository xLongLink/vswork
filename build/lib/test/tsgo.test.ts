/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, suite, test } from 'node:test';
import { createTsgoStream, spawnTsgo } from '../tsgo.ts';

suite('tsgo', () => {
	let root: string;
	let project: string;

	before(async () => {
		root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscode-tsgo-completion-'));
		project = path.join(root, 'tsconfig.json');
		await fs.writeFile(project, JSON.stringify({
			compilerOptions: { types: [], target: 'es2024' },
			files: ['entry.ts'],
		}));
		await fs.writeFile(path.join(root, 'entry.ts'), 'export const value = 1;');
	});

	after(async () => {
		await fs.rm(root, { recursive: true, force: true });
	});

	test('type checking preserves the emitting compiler cache and writes no JavaScript', async () => {
		const cache = path.join(root, 'tsconfig.tsbuildinfo');
		await fs.writeFile(cache, 'existing cache');
		await spawnTsgo(project, { taskName: 'test', noEmit: true });
		assert.equal(await fs.readFile(cache, 'utf8'), 'existing cache');
		await assert.rejects(fs.access(path.join(root, 'entry.js')), { code: 'ENOENT' });
	});

	test('reports compiler failures through the watch stream', async () => {
		const stream = createTsgoStream(path.join(root, 'missing.json'), { taskName: 'test', noEmit: true });
		const error = await new Promise<Error>((resolve, reject) => {
			stream.once('end', () => reject(new Error('Expected a stream error')));
			stream.once('error', resolve);
		});
		assert.match(error.message, /tsgo exited with code/);
	});
});
