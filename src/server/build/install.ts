/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import { userInfo } from 'node:os';
import path from 'node:path';

import { $ } from 'bun';

import { applyEnv, buildNativeModules } from '../../../tools/install/native.ts';

const root = path.resolve(import.meta.dirname, '../../..');
const runtimes = path.join(root, 'build/runtimes');
const modules = path.join(runtimes, 'server/node_modules');

function getRemoteEnv() {
    return applyEnv(
        { ...process.env },
        {
            CC: process.env.VSCODE_REMOTE_CC || undefined,
            CXX: process.env.VSCODE_REMOTE_CXX || undefined,
            CFLAGS: undefined,
            CXXFLAGS: process.env.VSCODE_REMOTE_CXXFLAGS || undefined,
            LDFLAGS: process.env.VSCODE_REMOTE_LDFLAGS || undefined
        }
    );
}

export async function installRuntimes() {
    const env = getRemoteEnv();
    const container = process.env.VSCODE_REMOTE_DEPENDENCIES_CONTAINER_NAME;
    if (!container) {
        await $`${process.execPath} install --frozen-lockfile`.cwd(runtimes).env(env);
        await buildNativeModules(runtimes, modules, env);
        return;
    }

    const { bunImage } = await import('../../../tools/install/bunImage.ts');
    const containerPlatform = process.env.VSCODE_REMOTE_DEPENDENCIES_CONTAINER_PLATFORM;
    const platform = containerPlatform ? ['--platform', containerPlatform] : [];
    const image = await bunImage(container, platform, true);
    const sudo = (args: string[]) => $`sudo ${args}`.cwd(root).env(env);
    const { uid, gid } = userInfo();
    const store = path.join(root, '.build/bun-store-container');
    try {
        await sudo([
            'docker',
            'run',
            '--rm',
            ...platform,
            '-v',
            `${process.env.VSCODE_HOST_MOUNT}:/root/vscode`,
            '-w',
            '/root/vscode/build/runtimes',
            image,
            'sh',
            '-c',
            'chown -R root:root . && bun install --frozen-lockfile --cache-dir /root/vscode/.build/bun-store-container && bun /root/vscode/src/server/build/install.ts'
        ]);
    } finally {
        await sudo(['chown', '-R', `${uid}:${gid}`, runtimes, ...(existsSync(store) ? [store] : [])]);
    }
}

if (import.meta.main) {
    await buildNativeModules(runtimes, modules, getRemoteEnv());
}
