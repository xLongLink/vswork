/* SPDX-License-Identifier: MIT */

import { rm } from 'node:fs/promises';
import path from 'node:path';

import { runTypeScript } from '@vswork/core/build/typescript.ts';

import { extensionProjects } from './extensionProjects.mts';

const root = path.resolve(import.meta.dirname, '../../..');
const command = process.argv[2];

if (command === 'check') {
    await Promise.all(extensionProjects.map((project) => runTypeScript(path.join(root, project), 'extensions')));
} else if (command === 'clean') {
    const outputs = new Set(['web/extensions/out']);
    for (const project of extensionProjects) {
        const directory = path.dirname(project);
        outputs.add(`${directory}/out`);
        outputs.add(`${directory}/dist`);
        outputs.add(`${directory}/tsconfig.tsbuildinfo`);
    }
    await Promise.all(
        Array.from(outputs, (output) => rm(path.join(root, output), { recursive: true, force: true, maxRetries: 5 }))
    );
} else {
    throw new Error(`Unknown extensions command: ${command}`);
}
