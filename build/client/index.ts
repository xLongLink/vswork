/* SPDX-License-Identifier: MIT */

import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { $, file, Glob, write } from 'bun';

import product from '../../product.json' with { type: 'json' };
import { removeOutput } from '../../web/core/build/buildFiles.ts';
import { getProductionDependencies, toFlatProductionDependencies } from '../../web/core/build/dependencies.ts';
import { createGlobFilter } from '../../web/core/build/glob.ts';
import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '../../web/core/build/transpile.ts';
import { prepareDistribution, webAssets } from '../../web/web/build/distribution.ts';
import { webDependencies } from '../../web/web/build/runtime.ts';
import serverRuntime from '../runtimes/package.json' with { type: 'json' };

const root = path.resolve(import.meta.dirname, '../..');
const runtime = path.join(root, 'build/runtimes');
const workspaceRuntime = process.argv[2] === '--workspace-runtime';
const destination = workspaceRuntime ? 'dist/workspace-runtime' : 'dist/client';
const assets = new Glob('**/*');

async function packageWeb() {
    const { bundle, version } = await prepareDistribution('web', !workspaceRuntime);
    const files = new Map<string, string>();
    const includeAsset = createGlobFilter(['**', '!**/*.{js,css}.map']);
    const sources = [[bundle, 'out']];
    if (!workspaceRuntime) sources.push(['.build/web/extensions', 'extensions']);
    for (const [cwd, prefix] of sources) {
        for (const relative of assets.scanSync({ cwd, dot: prefix === 'extensions', followSymlinks: true })) {
            if (includeAsset(relative)) {
                files.set(path.join(prefix, relative), path.join(cwd, relative));
            }
        }
    }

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
    const dependencies = webDependencies(serverRuntime.dependencies);
    const packages = getProductionDependencies(runtime, dependencies);
    for (const { source, folder, base } of toFlatProductionDependencies(packages)) {
        const prefix = path.relative(base, folder);
        for (const relative of assets.scanSync({ cwd: source })) {
            const target = path.join(prefix, relative).replaceAll('\\', '/');
            if (includeDependency(target)) {
                files.set(target, path.join(source, relative));
            }
        }
    }
    for (const name of webAssets) {
        files.set(name, path.join(root, 'web/web/resources/server', name));
    }
    files.set('index.html', path.join(root, 'web/web/src/index.html'));
    files.set(product.licenseFileName, path.join(root, product.licenseFileName));

    const manifest = { name: product.nameShort, version, private: true, dependencies, type: 'module' };
    await removeOutput(destination);
    await write(path.join(destination, 'package.json'), JSON.stringify(manifest, null, 2));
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

if (import.meta.main) {
    if (process.argv.length > (workspaceRuntime ? 3 : 2))
        throw new Error('Usage: bun build/client/index.ts [--workspace-runtime]');
    process.chdir(root);
    await packageWeb();
    if (!workspaceRuntime) await $`bash web/artcraft/build/install.sh ${destination}`;
    console.log(destination);
}
