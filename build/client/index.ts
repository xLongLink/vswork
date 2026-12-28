/* SPDX-License-Identifier: MIT */

import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { $, file, Glob, write } from 'bun';

import packageJson from '../../package.json' with { type: 'json' };
import product from '../../product.json' with { type: 'json' };
import { packageWebExtensions } from '../../src/extensions/build/package.mts';
import { runBundle } from '../bundle/run.ts';
import { bundleDirectory } from '../bundle/targets.ts';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { writeISODate } from '../lib/date.ts';
import { getFlatProductionDependencies } from '../lib/dependencies.ts';
import { getVersion } from '../lib/getVersion.ts';
import { createGlobFilter } from '../lib/glob.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import webRuntime from '../runtimes/web/package.json' with { type: 'json' };
import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '../shared/transpile.ts';

const root = path.resolve(import.meta.dirname, '../..');
const runtime = path.join(root, 'build/runtimes/web');
const destination = 'dist/client';
const assets = new Glob('**/*');

async function packageWeb(bundle: string) {
    const files = new Map<string, string>();
    const includeAsset = createGlobFilter(['**', '!**/*.{js,css}.map']);
    for (const [cwd, prefix] of [
        [bundle, 'out'],
        ['.build/web/extensions', 'extensions']
    ]) {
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
    for (const { source, folder, base } of getFlatProductionDependencies(runtime)) {
        const prefix = path.relative(base, folder);
        for (const relative of assets.scanSync({ cwd: source })) {
            const target = path.join(prefix, relative).replaceAll('\\', '/');
            if (includeDependency(target)) {
                files.set(target, path.join(source, relative));
            }
        }
    }
    for (const name of ['favicon.ico', 'manifest.json', 'code-192.png', 'code-512.png']) {
        files.set(name, path.join(root, 'src/resources/server', name));
    }
    files.set('index.html', path.join(root, 'src/web/src/index.html'));
    const license = path.join(root, 'build/runtimes/LICENSE');
    if (await file(license).exists()) {
        files.set('LICENSE', license);
    }

    const quality = (product as { quality?: string }).quality;
    const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;
    const manifest = { ...webRuntime, name: product.nameShort, version, type: 'module' };
    await rm(destination, { recursive: true, force: true, maxRetries: 5 });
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
    if (process.argv.length > 2) throw new Error('Usage: bun build/client/index.ts');
    process.chdir(root);
    writeApiProposalNames();
    await writeISODate('out-build');
    copyCodicons();
    await packageWebExtensions();
    await runBundle('web', true, `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core`);
    await packageWeb(bundleDirectory('web', true));
    await $`bash src/artcraft/build/install.sh ${destination}`;
    console.log(destination);
}
