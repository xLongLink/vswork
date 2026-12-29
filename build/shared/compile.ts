/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { MonacoGenerator } from '../../src/editor/build/monacoGenerator.ts';
import { buildExtensions } from '../../src/extensions/build/compile.mts';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { writeExtensionPointNames } from '../lib/extractExtensionPoints.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { runTypeScript } from '../lib/typescript.ts';
import { buildComponents } from './index.ts';
import { moduleRoots } from './layout.ts';

const project = path.resolve('build/config/tsconfig.json');

async function compileClient() {
    if (os.totalmem() < 4_000_000_000) {
        throw new Error('compilation requires 4GB of RAM');
    }
    await fs.rm('out', { recursive: true, force: true, maxRetries: 5 });
    copyCodicons();
    writeApiProposalNames();
    writeExtensionPointNames();
    new MonacoGenerator(false).execute();
    await Promise.all([
        buildComponents([...moduleRoots.keys()], { outDir: 'out', tests: true, compile: true }),
        runTypeScript(project, 'compile-src')
    ]);
}

if (import.meta.main) {
    Promise.all([
        compileClient(),
        runTypeScript(path.resolve('build/config/tsconfig.monaco.json'), 'monaco'),
        buildExtensions('compile')
    ]).catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
