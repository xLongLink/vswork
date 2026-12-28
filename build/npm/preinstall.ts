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
    if (process.platform === 'win32' && !hasSupportedVisualStudioVersion()) {
        console.error(
            '\x1b[1;31m*** Invalid C/C++ Compiler Toolchain. Please check https://github.com/microsoft/vscode/wiki/How-to-Contribute#prerequisites.\x1b[0;0m'
        );
        console.error(
            '\x1b[1;31m*** If you have Visual Studio installed in a custom location, you can specify it via the environment variable:\x1b[0;0m'
        );
        console.error(
            '\x1b[1;31m*** set vs2026_install=<path> (or vs2022_install / vs2019_install for older versions)\x1b[0;0m'
        );
        throw new Error();
    }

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
        if (headers && fs.existsSync(headers)) {
            fs.cpSync(headerOverlayDir, headers, { recursive: true });
        }
    }
}

function hasSupportedVisualStudioVersion() {
    // Translated over from
    // https://source.chromium.org/chromium/chromium/src/+/master:build/vs_toolchain.py;l=140-175
    // Visual Studio 2026 installs into a folder named after its major version instead of its year.
    const supportedVersions = [
        { year: '2026', folder: '18' },
        { year: '2022', folder: '2022' },
        { year: '2019', folder: '2019' }
    ];

    const editions = ['Enterprise', 'Professional', 'Community', 'Preview', 'BuildTools', 'IntPreview'];
    for (const { year, folder } of supportedVersions) {
        const vsPath = process.env[`vs${year}_install`];
        if (vsPath && fs.existsSync(vsPath)) {
            return true;
        }
        for (const dir of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
            if (
                dir &&
                editions.some((edition) => fs.existsSync(path.join(dir, 'Microsoft Visual Studio', folder, edition)))
            ) {
                return true;
            }
        }
    }
    return false;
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
