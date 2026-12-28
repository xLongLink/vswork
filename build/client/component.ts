/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from 'bun';
import { globSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { copyCodicons } from '../lib/prepareClient.ts';
import { emit } from './index.ts';
import { moduleRoots } from './layout.ts';

const component = path.basename(process.cwd());
const testing = process.argv[2] === 'test';
process.chdir(path.resolve(import.meta.dirname, '../..'));
const components = new Set([component]);
for (const name of components) {
	if (!moduleRoots.has(name)) {
		throw new Error(`Unknown component: ${name}`);
	}
	const pkg = await Bun.file(`src/${name}/package.json`).json();
	const dependencies = testing ? { ...pkg.dependencies, ...pkg.devDependencies } : pkg.dependencies;
	for (const id of Object.keys(dependencies)) {
		if (id.startsWith('@vswork/')) {
			components.add(id.slice('@vswork/'.length));
		}
	}
}
copyCodicons();
await emit('out', !testing, [...components]);
if (testing) {
	const files = globSync(`src/${component}/src/**/test/**/*.test.ts`);
	if (!files.length) {
		throw new Error(`No tests found for ${component}`);
	}
	const list = `.build/test-plan/${component}.txt`;
	mkdirSync(path.dirname(list), { recursive: true });
	writeFileSync(list, files.join('\n'));
	await $`bun run test-node --runList ${list} ${process.argv.slice(3)}`;
}
