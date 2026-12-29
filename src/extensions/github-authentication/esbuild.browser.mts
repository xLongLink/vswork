/// <reference types="../../../build/node_modules/@types/bun" />
/// <reference types="node" />
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as path from 'node:path';

import { run } from '../esbuild-extension-common.mts';

const srcDir = path.join(import.meta.dirname, 'src');
const outDir = path.join(import.meta.dirname, 'dist', 'browser');

/**
 * Plugin that rewrites `./node/*` imports to `./browser/*` for the web build,
 * replacing the platform-specific implementations with their browser equivalents.
 */
const platformModulesPlugin: Bun.BunPlugin = {
    name: 'platform-modules',
    setup(build) {
        build.onResolve({ filter: /\/node\// }, (args) => {
            if (args.kind !== 'import-statement' || !args.path.startsWith('.')) {
                return;
            }
            const remapped = args.path.replace('/node/', '/browser/');
            return { path: Bun.resolveSync(remapped, path.dirname(args.importer)) };
        });
    }
};

await run(
    {
        platform: 'browser',
        entryPoints: { extension: path.join(srcDir, 'extension.ts') },
        srcDir,
        outdir: outDir,
        additionalOptions: {
            plugins: [platformModulesPlugin],
            tsconfig: path.join(import.meta.dirname, 'tsconfig.browser.json')
        }
    },
    process.argv
);
