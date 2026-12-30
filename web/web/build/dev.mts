/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { clientOutput } from '@vswork/core/build/layout.ts';
import open from 'open';

const require = createRequire(import.meta.url);
const testWebLocation = require.resolve('@vscode/test-web');

const APP_ROOT = path.join(import.meta.dirname, '../../..');

async function main() {
    const forwarded = process.argv.slice(2);
    const { values: args } = parseArgs({
        args: forwarded,
        strict: false,
        allowNegative: true,
        options: {
            help: { type: 'boolean' },
            host: { type: 'string' },
            port: { type: 'string' },
            browser: { type: 'string' },
            browserType: { type: 'string' }
        }
    });

    if (args.help) {
        console.log(
            'bun run --cwd web/web dev [folderMountPath] [options]\n' +
                '                           Start with an empty workspace and no folder opened in explorer\n' +
                '  folderMountPath          Open local folder (eg: use `.` to open current directory)\n'
        );
        process.exitCode = await Bun.spawn([process.execPath, testWebLocation, '--help'], { stdout: 'inherit' }).exited;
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

    let openSystemBrowser = false;
    if (!args.browser && !args.browserType) {
        serverArgs.push('--browserType', 'none');
        openSystemBrowser = true;
    }

    // test-web expects the packaged directory layout alongside the development output.
    const sources = await fs.promises.mkdtemp(path.join(APP_ROOT, '.build', 'test-web-'));
    process.on('exit', () => fs.rmSync(sources, { recursive: true, force: true }));
    const buildLib = path.join(sources, 'build', 'lib');
    await fs.promises.mkdir(buildLib, { recursive: true });
    await fs.promises.symlink(
        require.resolve('vscode-extensions/build/extensions.mts'),
        path.join(buildLib, 'extensions.ts')
    );
    await fs.promises.symlink(path.join(APP_ROOT, clientOutput), path.join(sources, 'out'), 'junction');
    for (const [name, source] of Object.entries({
        node_modules: 'node_modules',
        extensions: 'web/extensions',
        resources: 'web/web/resources'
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

    const server = Bun.spawn([process.execPath, testWebLocation, ...serverArgs], {
        stdio: ['inherit', 'inherit', 'inherit']
    });
    process.on('SIGINT', () => server.kill('SIGINT'));
    process.on('SIGTERM', () => server.kill());
    if (openSystemBrowser) {
        await open(`http://${HOST}:${PORT}/`);
    }
    process.exitCode = await server.exited;
}

await main();
