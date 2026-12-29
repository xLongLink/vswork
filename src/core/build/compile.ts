/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { copyCodicons } from './codicons.ts';
import { buildComponents } from './components.ts';

export async function compile(component: string, options: { outDir?: string; tests?: boolean } = {}) {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    copyCodicons(repoRoot);
    await buildComponents([component], { ...options, repoRoot });
}
