/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm } from 'node:fs/promises';
import path from 'node:path';

import { $ } from 'bun';

import { clientOutput, componentPath, moduleRoots, productOutput } from '../web/core/build/layout.ts';

const root = path.dirname(import.meta.dirname);
const outputs = [
    clientOutput,
    productOutput,
    '.build/editor-src',
    '.build/monaco',
    '.build/bundles',
    'test/monaco/esm-check/out',
    '.build/build-fast/state.json',
    '.build/components',
    '.build/test-plan',
    '.build/extensions',
    '.build/web/extensions'
];

for (const name of moduleRoots.keys()) {
    outputs.push(`${componentPath(name)}/dist`);
}
await $`bun run --cwd web/extensions clean`.cwd(root);
await Promise.all(outputs.map((dir) => rm(path.join(root, dir), { recursive: true, force: true, maxRetries: 5 })));
console.log('Removed client, extension and bundle outputs.');
