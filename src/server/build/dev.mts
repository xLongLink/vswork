/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { clientOutput } from '@vswork/core/build/layout.ts';
import { prepareLaunch } from '@vswork/desktop/build/launch.ts';
import open from 'open';

import { parseServerArgs, startServer } from './startServer.mts';

const entryPoint = path.join(import.meta.dirname, '../../..', clientOutput, 'server-main.js');

async function main() {
    const { values: args, forwarded, enabled } = parseServerArgs('launch');
    await prepareLaunch('server');
    process.env.NODE_ENV = 'development';
    process.env.VSCODE_DEV = '1';

    if (args.help) {
        console.log('bun run --cwd src/server dev [options]\n' + ' --launch              Opens a browser');
        startServer(entryPoint, ['--help']);
        return;
    }

    process.env.VSCODE_SERVER_PORT = '9888';

    startServer(
        entryPoint,
        forwarded,
        enabled
            ? (address) => {
                  open(address).catch(console.error);
              }
            : undefined
    );
}

await main();
