/// <reference types="../../../build/node_modules/@types/bun" />
/// <reference types="node" />
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import fs from 'fs';
import path from 'path';

import { resolvePackageDirectory } from '../esbuild-common.mts';
import { buildWebview } from '../esbuild-webview-common.mts';

// The Markdown preview shares these assets and renders with the plugin's KaTeX.
const markdownItKatexDir = fs.realpathSync(resolvePackageDirectory(import.meta.dirname, '@vscode/markdown-it-katex'));
const katexDir = resolvePackageDirectory(markdownItKatexDir, 'katex');

function postBuild(outDir: string) {
    fs.copyFileSync(path.join(katexDir, 'dist', 'katex.min.css'), path.join(outDir, 'katex.min.css'));

    const fontsDir = path.join(katexDir, 'dist', 'fonts');
    const fontsOutDir = path.join(outDir, 'fonts/');

    fs.mkdirSync(fontsOutDir, { recursive: true });

    for (const file of fs.readdirSync(fontsDir)) {
        if (file.endsWith('.woff2')) {
            fs.copyFileSync(path.join(fontsDir, file), path.join(fontsOutDir, file));
        }
    }
}

await buildWebview(
    import.meta.dirname,
    'notebook',
    'notebook-out',
    ['index.ts', 'katex.ts'],
    {
        plugins: [
            {
                name: 'shared-katex',
                setup(build) {
                    // Resolve both import and require to the plugin's copy of KaTeX.
                    const entry = require.resolve('katex', { paths: [markdownItKatexDir] });
                    build.onResolve({ filter: /^katex$/ }, () => ({ path: entry }));
                }
            }
        ]
    },
    postBuild
);
