/* SPDX-License-Identifier: MIT */

import { rm } from 'node:fs/promises';
import path from 'node:path';

import { moduleRoots } from './layout.ts';

const component = path.basename(process.cwd());
if (!moduleRoots.has(component) || process.cwd() !== path.resolve(import.meta.dirname, '../..', component)) {
    throw new Error(`Unknown component: ${component}`);
}
await Promise.all([
    rm('dist', { recursive: true, force: true }),
    rm(`../../.build/components/${component}.sha`, { force: true }),
    rm(`../../.build/test-plan/${component}.txt`, { force: true })
]);
