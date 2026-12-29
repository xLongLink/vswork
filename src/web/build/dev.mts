/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { clientOutput } from '@vswork/core/build/layout.ts';
import { parseServerArgs, startServer } from '@vswork/server/build/startServer.mts';
import open from 'open';
import { getBuiltInExtensions } from 'vscode-extensions/build/builtInExtensions.mts';

const testWebLocation = createRequire(import.meta.url).resolve('@vscode/test-web');

const APP_ROOT = path.join(import.meta.dirname, '../../..');
const WEB_DEV_EXTENSIONS_ROOT = path.join(APP_ROOT, '.build', 'builtInWebDevExtensions');

const WEB_PLAYGROUND_VERSION = '0.0.13';

async function main() {
    const { values: args, forwarded, enabled } = parseServerArgs('playground');

    if (args.help) {
        console.log(
            'bun run --cwd src/web dev [folderMountPath] [options]\n' +
                '                           Start with an empty workspace and no folder opened in explorer\n' +
                '  folderMountPath          Open local folder (eg: use `.` to open current directory)\n' +
                '  --playground             Include the vscode-web-playground extension\n'
        );
        startServer(testWebLocation, ['--help']);
        return;
    }

    const serverArgs = [];

    const HOST = typeof args.host === 'string' ? args.host : 'localhost';
    const PORT = typeof args.port === 'string' ? args.port : '8080';

    if (args.host === undefined) {
        serverArgs.push('--host', HOST);
    }
    if (args.port === undefined) {
        serverArgs.push('--port', PORT);
    }

    await getBuiltInExtensions();
    if (enabled) {
        serverArgs.push('--extensionPath', WEB_DEV_EXTENSIONS_ROOT);
        serverArgs.push('--folder-uri', 'memfs:///sample-folder');
        await ensureWebDevExtensions(!!args.verbose);
    }

    let openSystemBrowser = false;
    if (!args.browser && !args.browserType) {
        serverArgs.push('--browserType', 'none');
        openSystemBrowser = true;
    }

    // test-web expects the packaged directory layout alongside the development output.
    const sources = await fs.promises.mkdtemp(path.join(APP_ROOT, '.build', 'test-web-'));
    process.on('exit', () => fs.rmSync(sources, { recursive: true, force: true }));
    await fs.promises.mkdir(path.join(sources, '.build'));
    await fs.promises.symlink(path.join(APP_ROOT, clientOutput), path.join(sources, 'out'), 'junction');
    for (const [name, source] of Object.entries({
        build: 'build',
        node_modules: 'node_modules',
        '.build/builtInExtensions': '.build/builtInExtensions',
        extensions: 'src/extensions',
        resources: 'src/web/resources'
    })) {
        await fs.promises.symlink(path.join(APP_ROOT, source), path.join(sources, name), 'junction');
    }
    for (const name of ['package.json', 'product.json', 'product.overrides.json']) {
        if (fs.existsSync(path.join(APP_ROOT, name))) {
            await fs.promises.copyFile(path.join(APP_ROOT, name), path.join(sources, name));
        }
    }
    serverArgs.push('--sourcesPath', sources);

    serverArgs.push(...forwarded);

    startServer(testWebLocation, serverArgs);
    if (openSystemBrowser) {
        await open(`http://${HOST}:${PORT}/`);
    }
}

async function downloadPlaygroundFile(fileName: string, base: string, destinationRoot: string) {
    const url = new URL(fileName, base);
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to download ${url}: ${response.status}`);
    }
    const destination = path.join(destinationRoot, fileName);
    await fs.promises.mkdir(path.dirname(destination), { recursive: true });
    await fs.promises.writeFile(destination, new Uint8Array(await response.arrayBuffer()));
}

async function ensureWebDevExtensions(verbose: boolean) {
    // Playground (https://github.com/microsoft/vscode-web-playground)
    const webDevPlaygroundRoot = path.join(WEB_DEV_EXTENSIONS_ROOT, 'vscode-web-playground');
    let installedVersion: unknown;
    try {
        const manifest: unknown = JSON.parse(
            await fs.promises.readFile(path.join(webDevPlaygroundRoot, 'package.json'), 'utf8')
        );
        if (manifest && typeof manifest === 'object' && 'version' in manifest) {
            installedVersion = manifest.version;
        }
    } catch {
        // Missing or invalid manifest: download the extension again.
    }

    if (installedVersion !== WEB_PLAYGROUND_VERSION) {
        if (verbose) {
            console.log(`Web Development extensions: Downloading vscode-web-playground to ${webDevPlaygroundRoot}`);
        }
        const playgroundRepo = `https://raw.githubusercontent.com/microsoft/vscode-web-playground/main/`;
        await Promise.all(
            ['package.json', 'dist/extension.js', 'dist/extension.js.map'].map((fileName) =>
                downloadPlaygroundFile(fileName, playgroundRepo, webDevPlaygroundRoot)
            )
        );
    } else {
        if (verbose) {
            console.log(`Web Development extensions: Using existing vscode-web-playground in ${webDevPlaygroundRoot}`);
        }
    }
}

await main();
