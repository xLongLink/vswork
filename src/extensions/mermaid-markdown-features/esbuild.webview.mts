/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
/// <reference types="../../../build/node_modules/@types/bun" />
import path from 'node:path';

import { resolvePackageDirectory } from '../esbuild-common.mts';
import { buildWebview, bundleScripts } from '../esbuild-webview-common.mts';

const root = import.meta.dirname;
const src = path.join(root, 'preview-src');
const icons = path.join(resolvePackageDirectory(root, '@vscode/codicons'), 'dist', 'codicon.css');
const loader = { '.ttf': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' } as const;

// Notebook renderers can only load chunks from the folder of their entry module.
const files = {
    [path.join(src, 'markdown-preview.js')]: `import './markdown/index.ts';`,
    [path.join(src, 'notebook.js')]: `export { activate } from './notebook/index.ts';`,
    [path.join(src, 'markdown-editor.js')]: `import './markdownEditor/index.ts';`,
    [path.join(src, 'chat.js')]: `import './chat/index.ts';`,
    [path.join(src, 'diagram-editor.js')]: `import './chat/index-editor.ts';`
};

await buildWebview(root, 'preview-src', 'webview-out', [...Object.keys(files), icons], {
    files,
    loader,
    splitting: true,
    plugins: [
        {
            name: 'diagram-styles',
            setup(build) {
                build.onLoad({ filter: /diagramStyles\.css$/ }, async (args) => {
                    const [css] = await bundleScripts([args.path], { loader });
                    return { contents: await css.text(), loader: 'text' };
                });
            }
        }
    ]
});
