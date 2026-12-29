/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildComponents } from '../src/core/build/components.ts';
import { clientOutput, moduleRoots } from '../src/core/build/layout.ts';
import { runTypeScript } from '../src/core/build/typescript.ts';
import { MonacoGenerator } from '../src/editor/build/monacoGenerator.ts';
import { buildExtensions } from '../src/extensions/build/compile.mts';
import { prepareClient } from './prepareClient.ts';

const project = path.resolve('build/config/tsconfig.json');

async function compileClient() {
    if (os.totalmem() < 4_000_000_000) {
        throw new Error('compilation requires 4GB of RAM');
    }
    await fs.rm(clientOutput, { recursive: true, force: true, maxRetries: 5 });
    await prepareClient();
    new MonacoGenerator(false).execute();
    await Promise.all([
        buildComponents([...moduleRoots.keys()], { outDir: clientOutput, tests: true, compile: true }),
        runTypeScript(project, 'compile-src')
    ]);
}

if (import.meta.main) {
    Promise.all([
        compileClient(),
        runTypeScript(path.resolve('src/editor/tsconfig.monaco.json'), 'monaco'),
        buildExtensions('compile')
    ]).catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
