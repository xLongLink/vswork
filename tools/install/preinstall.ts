/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import path from 'path';

import { isCloudSandbox } from './cloudSandbox.ts';
import { headerOverlayDir, nodeGypArgs, readNativeBuildConfig } from './nativeBuildEnv.ts';
import { getNodeGypHeadersDirectory, installNodeGypHeaders } from './nodeGypHeaders.ts';

export async function installHeaders(root: string, desktop: boolean, remote: boolean) {
    if (!desktop && !remote) {
        return;
    }
    if (process.platform !== 'linux') throw new Error('Native builds require Linux.');
    if (process.arch !== os.arch()) {
        console.error(
            `\x1b[1;31m*** ARCHITECTURE MISMATCH: Bun is ${process.arch}, but your OS architecture is ${os.arch()}. ***\x1b[0;0m`
        );
        console.error(`\x1b[1;31m*** This can greatly increase the build time of vs code. ***\x1b[0;0m`);
    }
    const local = desktop ? getHeaderInfo(root) : undefined;
    const server = remote ? getHeaderInfo(path.join(root, 'build/runtimes')) : undefined;
    for (const info of [local, server]) {
        if (info) {
            await installNodeGypHeaders(nodeGypArgs(root), info.disturl, info.target);
        }
    }

    // The Electron overlay supports GCC 11 and 12.
    if (local) {
        const headers = getNodeGypHeadersDirectory(local.target);
        if (fs.existsSync(headers)) {
            fs.cpSync(headerOverlayDir, headers, { recursive: true });
        }
    }
}

function getHeaderInfo(rootDir: string): { disturl: string; target: string } | undefined {
    const config = readNativeBuildConfig(rootDir);
    if (config?.target === undefined) {
        return undefined;
    }
    const disturl =
        isCloudSandbox() && config.disturl === 'https://electronjs.org/headers'
            ? 'https://artifacts.electronjs.org/headers/dist'
            : config.disturl;
    return { disturl, target: config.target };
}

if (import.meta.main) {
    await installHeaders(path.resolve(import.meta.dirname, '../..'), true, true);
}
