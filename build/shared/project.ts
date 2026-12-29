/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';

import { $ } from 'bun';

import { copyCodicons } from '../lib/prepareClient.ts';
import { buildComponents } from './index.ts';
import { moduleRoots } from './layout.ts';

const root = path.resolve(import.meta.dirname, '../..');

export async function compile(component: string, options: { outDir?: string; tests?: boolean } = {}) {
    copyCodicons(root);
    await buildComponents([component], { ...options, repoRoot: root });
}

export async function clean(component: string) {
    if (!moduleRoots.has(component)) {
        throw new Error(`Unknown component: ${component}`);
    }
    await Promise.all([
        rm(path.join(root, 'src', component, 'dist'), { recursive: true, force: true }),
        rm(path.join(root, '.build/components', `${component}.sha`), { force: true }),
        rm(path.join(root, '.build/test-plan', `${component}.txt`), { force: true })
    ]);
}

export async function test(component: string, runtime: 'node' | 'electron', args: string[]) {
    if (runtime === 'node') {
        await compile(component, { outDir: 'out', tests: true });
    }
    const files = globSync(`src/${component}/tests/**/*.{test,integrationTest}.ts`, { cwd: root });
    if (!files.some((file) => file.endsWith('.test.ts'))) {
        throw new Error(`No tests found for ${component}`);
    }
    const list = path.join(root, '.build/test-plan', `${component}.txt`);
    await Bun.write(list, files.join('\n'));
    if (runtime === 'node') {
        await $`bun test/unit/node/index.ts --runList ${list} ${args}`.cwd(root);
        return;
    }
    await $`bun run test:electron --runList ${list} ${args}`.cwd(root);
    if (files.some((file) => file.endsWith('.integrationTest.ts'))) {
        await $`bun run test:integration --only-node-tests --runList ${list}`.cwd(root);
    }
}
