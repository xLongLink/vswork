/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { extractEditor } from '../standalone.ts';

test('editor extraction leaves external dependencies intact while copying explicitly mapped typings', t => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'editor-extraction-'));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const sourcesRoot = path.join(root, 'src');
	const destRoot = path.join(root, 'out');
	const dependency = path.join(root, 'dependency.ts');
	const typings = path.join(root, 'node_modules/@vscode/tree-sitter-wasm/wasm/web-tree-sitter.d.ts');
	fs.mkdirSync(path.dirname(typings), { recursive: true });
	fs.writeFileSync(typings, 'export interface Parser {}');
	fs.mkdirSync(path.join(sourcesRoot, 'typings'), { recursive: true });
	fs.writeFileSync(path.join(sourcesRoot, 'typings/css.d.ts'), '');
	fs.writeFileSync(path.join(sourcesRoot, 'tsconfig.monaco.json'), JSON.stringify({
		compilerOptions: { target: 'es2024', types: [], skipLibCheck: true }, include: []
	}));
	const original = 'export const value = 42;\nexport const unused = 0;';
	fs.writeFileSync(dependency, original);
	fs.writeFileSync(path.join(sourcesRoot, 'main.ts'), `import { value } from '../dependency'; console.log(value);`);
	extractEditor({
		sourcesRoot, destRoot, tsOutDir: '../esm', entryPoints: ['main.ts'], inlineEntryPoints: [],
		typings: [], shakeLevel: 1, importIgnorePattern: /\.css$/
	});
	assert.match(fs.readFileSync(path.join(destRoot, 'main.ts'), 'utf8'), /console\.log\(value\)/);
	assert.equal(fs.readFileSync(dependency, 'utf8'), original);
	assert.equal(fs.readFileSync(path.join(destRoot, '@vscode/tree-sitter-wasm.d.ts'), 'utf8'), 'export interface Parser {}');
});
