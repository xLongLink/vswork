/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { existsSync } from 'node:fs';
import path from 'node:path';

import { shouldDownloadElectron } from '../lib/electronVersion.ts';

const rootDir = path.resolve(import.meta.dirname, '..', '..');

async function runBun(...args: string[]) {
    const code = await Bun.spawn([process.execPath, ...args], {
        cwd: rootDir,
        stdio: ['inherit', 'inherit', 'inherit']
    }).exited;
    if (code !== 0) {
        process.exit(code);
    }
}

export async function prepareLaunch(target: 'desktop' | 'server' | 'cli') {
    if (process.env.VSCODE_SKIP_PRELAUNCH) {
        return;
    }
    if (!existsSync(path.join(rootDir, 'node_modules/.bun'))) {
        await runBun('install', '--frozen-lockfile');
    }
    if (target !== 'server' && shouldDownloadElectron(rootDir)) {
        await runBun('run', 'electron');
    }
    if (target !== 'cli') {
        await runBun('run', 'build');
    } else if (!existsSync(path.join(rootDir, 'out'))) {
        await runBun('run', 'compile');
    }

    // Can't require this until after dependencies are installed
    const { getBuiltInExtensions } = await import('../../src/extensions/build/builtInExtensions.mts');
    await getBuiltInExtensions();
}

if (import.meta.main) {
    await prepareLaunch('cli');
}
