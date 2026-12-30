/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import path from 'node:path';

import { $ } from 'bun';

import { compile } from '../../web/core/build/compile.ts';
import { clientOutput, componentPath, currentComponent } from '../../web/core/build/layout.ts';

const root = path.resolve(import.meta.dirname, '../..');

const component = currentComponent();
const [runtime, ...args] = process.argv.slice(2);
if (runtime !== 'node' && runtime !== 'electron') {
    throw new Error(`Unknown test target: ${component} (${runtime})`);
}
if (runtime === 'node') {
    await compile(component, { outDir: clientOutput, tests: true });
}
const command = runtime === 'node' ? 'test-node' : 'test:electron';
if (args.some((arg) => arg === '--run' || arg.startsWith('--run='))) {
    await $`bun run ${command} ${args}`.cwd(root);
} else {
    const files = globSync(`${componentPath(component)}/tests/**/*.{test,integrationTest}.ts`, { cwd: root });
    if (!files.some((file) => file.endsWith('.test.ts'))) {
        throw new Error(`No tests found for ${component}`);
    }
    const list = path.join(root, '.build/test-plan', `${component}.txt`);
    await Bun.write(list, files.join('\n'));
    await $`bun run ${command} --runList ${list} ${args}`.cwd(root);
    if (runtime === 'electron' && files.some((file) => file.endsWith('.integrationTest.ts'))) {
        await $`bun run test:integration --only-node-tests --runList ${list}`.cwd(root);
    }
}
