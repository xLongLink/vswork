/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import path from 'node:path';

import { $ } from 'bun';

import { compile } from '../../src/core/build/compile.ts';
import { clientOutput, moduleRoots } from '../../src/core/build/layout.ts';

const root = path.resolve(import.meta.dirname, '../..');

const component = path.basename(process.cwd());
const [runtime, ...args] = process.argv.slice(2);
if (!moduleRoots.has(component) || (runtime !== 'node' && runtime !== 'electron')) {
    throw new Error(`Unknown test target: ${component} (${runtime})`);
}
if (runtime === 'node') {
    await compile(component, { outDir: clientOutput, tests: true });
    if (args.some((arg) => arg === '--run' || arg.startsWith('--run='))) {
        await $`bun test/unit/node/index.ts ${args}`.cwd(root);
        process.exit(0);
    }
}
const files = globSync(`src/${component}/tests/**/*.{test,integrationTest}.ts`, { cwd: root });
if (!files.some((file) => file.endsWith('.test.ts'))) {
    throw new Error(`No tests found for ${component}`);
}
const list = path.join(root, '.build/test-plan', `${component}.txt`);
await Bun.write(list, files.join('\n'));
if (runtime === 'node') {
    await $`bun test/unit/node/index.ts --runList ${list} ${args}`.cwd(root);
} else {
    await $`bun run test:electron --runList ${list} ${args}`.cwd(root);
    if (files.some((file) => file.endsWith('.integrationTest.ts'))) {
        await $`bun run test:integration --only-node-tests --runList ${list}`.cwd(root);
    }
}
