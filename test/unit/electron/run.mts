/* SPDX-License-Identifier: MIT */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { electronExecutable, shouldDownloadElectron } from '../../../web/desktop/build/electronVersion.ts';

const root = resolve(import.meta.dirname, '../../..');

export async function ensureElectron() {
    if (!existsSync(resolve(root, 'node_modules/.bun'))) {
        await Bun.$`bun run setup`.cwd(root);
    }
    if (shouldDownloadElectron(root)) {
        await Bun.$`bun run electron`.cwd(root);
    }
}

if (import.meta.main) {
    await ensureElectron();
    const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_ENABLE_LOGGING: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = await Bun.spawn(
        [
            electronExecutable(root),
            'test/unit/electron/index.js',
            `--crash-reporter-directory=${root}/.build/crashes`,
            ...process.argv.slice(2)
        ],
        { cwd: root, env, stdio: ['inherit', 'inherit', 'inherit'] }
    ).exited;
    process.exitCode = process.platform === 'win32' && code === 255 ? 0 : code;
}
