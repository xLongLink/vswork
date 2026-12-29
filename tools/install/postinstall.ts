/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { buildBrowserLibraries } from '../../src/core/build/browserLibraries.ts';
import { installRuntimes } from '../../src/server/build/install.ts';
import { finishCloudSandbox } from './cloudSandbox.ts';
import { buildNativeModules } from './native.ts';
import { installHeaders } from './preinstall.ts';
import { getPinnedBunVersion } from './toolchain.ts';

const root = path.resolve(import.meta.dirname, '../..');
const pinned = getPinnedBunVersion(root);
if (pinned && process.env.npm_config_user_agent?.split(' ')[0] !== `bun/${pinned}`) {
    throw new Error(`Use "bun run setup" with Bun ${pinned}.`);
}

await buildBrowserLibraries();

const target = process.env.VSWORK_NATIVE;
if (!target) {
    process.exit(0);
}
const desktop = target === 'desktop' || target === 'all';
const remote = target === 'server' || target === 'all';
if (!desktop && !remote) {
    throw new Error(`Unknown VSWORK_NATIVE target: ${target}`);
}
await installHeaders(root, desktop, remote);

const tasks: (() => Promise<void>)[] = [];
if (desktop) {
    tasks.push(() => buildNativeModules(root, path.join(root, 'node_modules'), { ...process.env }));
}
if (remote) {
    tasks.push(installRuntimes);
}

const failures: unknown[] = [];
const run = async (task: () => Promise<void>) => {
    try {
        await task();
    } catch (error) {
        failures.push(error);
    }
};
if (process.env.VSCODE_SEQUENTIAL_NATIVE_INSTALLS) {
    for (const task of tasks) {
        await run(task);
    }
} else {
    await Promise.all(tasks.map(run));
}
if (failures.length) {
    throw new AggregateError(failures, 'Dependency installation failed');
}

finishCloudSandbox();
