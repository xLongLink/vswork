/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { copyCodicons } from './codicons.ts';
import { buildComponents } from './components.ts';
import { clientOutput, currentComponent } from './layout.ts';

export async function compile(component: string, options: { outDir?: string; tests?: boolean } = {}) {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    copyCodicons(repoRoot);
    await buildComponents([component], { ...options, repoRoot });
}

if (import.meta.main) {
    const component = currentComponent();
    const assemble = (component === 'sessions' || component === 'web') && process.argv[2] === 'assemble';
    await compile(component, assemble ? { outDir: clientOutput } : {});
}
