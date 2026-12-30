/* SPDX-License-Identifier: MIT */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { file, Glob, write } from 'bun';

import { getProductionDependencies, toFlatProductionDependencies } from '../core/build/dependencies.ts';
import { createGlobFilter } from '../core/build/glob.ts';
import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '../core/build/transpile.ts';
import manifest from '../package.json' with { type: 'json' };

export async function copyRuntime(destination: string) {
    const assets = new Glob('**/*');
    const files = new Map<string, string>();
    const includeDependency = createGlobFilter(
        [
            '**',
            '!**/node_modules/**/*.{txt,json,md,ts,js.map,mjs.map}',
            '!**/node_modules/**/{LICENSE,CONTRIBUTORS}',
            '!**/node_modules/**/{docs,example,examples}/**',
            '!**/node_modules/jschardet/index.js',
            '!**/node_modules/jschardet/src/**',
            '!**/node_modules/jschardet/dist/jschardet.js',
            '!**/node_modules/vscode-textmate/webpack.config.js',
            '!**/node_modules/@xterm/xterm/src/**',
            '!**/node_modules/@xterm/addon-{clipboard,image,ligatures,progress,search,unicode11,webgl}/{src,out}/**',
            '!**/node_modules/@xterm/addon-search/fixtures/**',
            '!**/node_modules/@microsoft/{1ds-core-js,1ds-post-js,applicationinsights-core-js,applicationinsights-shims}/**',
            '!**/node_modules/vsda/**',
            '**/node_modules/@vscode/vscode-languagedetection/model/**',
            '**/node_modules/@vscode/tree-sitter-wasm/wasm/**',
            '**/node_modules/@microsoft/1ds-core-js/{dist,bundle}/ms.core.min.js',
            '**/node_modules/@microsoft/1ds-post-js/{dist,bundle}/ms.post.min.js',
            '**/node_modules/@microsoft/applicationinsights-core-js/browser/applicationinsights-core-js.min.js',
            '**/node_modules/@microsoft/applicationinsights-shims/dist/umd/applicationinsights-shims.min.js',
            '**/node_modules/vsda/rust/web/**',
            '!**/package-lock.json',
            '!**/{test,tests}/**',
            '!node_modules/**/node_modules/**'
        ],
        false
    );
    const packages = getProductionDependencies(process.cwd(), manifest.dependencies);
    for (const { source, folder, base } of toFlatProductionDependencies(packages)) {
        const prefix = path.relative(base, folder);
        for (const relative of assets.scanSync({ cwd: source })) {
            const target = path.join(prefix, relative).replaceAll('\\', '/');
            if (includeDependency(target)) {
                files.set(target, path.join(source, relative));
            }
        }
    }
    await mapWithConcurrency([...files], MAX_CONCURRENT_FILE_OPERATIONS, async ([relative, source]) => {
        const target = path.join(destination, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(source, target);
        // Strip the UTF-8 BOM without decoding binary assets.
        const input = file(source);
        if (UTF8_BOM.equals(await input.slice(0, UTF8_BOM.length).bytes())) {
            await write(target, await input.slice(UTF8_BOM.length).bytes());
        }
    });
}
