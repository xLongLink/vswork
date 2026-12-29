/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import path from 'node:path';

import { electronExecutable } from '../../../build/lib/electronVersion.ts';
import { prepareLaunch } from '../../../build/shared/launch.ts';

const root = path.resolve(import.meta.dirname, '../../..');

export async function launchDesktop(cli: boolean) {
    const args = process.argv.slice(2);
    if (!cli && process.platform === 'linux') {
        if (!process.env.DISPLAY && process.env.WSL_DISTRO_NAME && Bun.which('powershell.exe')) {
            process.execve!(
                '/bin/bash',
                ['bash', path.join(import.meta.dirname, 'wsl.sh'), root, ...args],
                process.env
            );
        }
        if (existsSync('/mnt/wslg/versions.txt')) {
            args.unshift('--disable-gpu');
        } else if (existsSync('/.dockerenv') || process.env.GITHUB_ENVIRONMENT_ID) {
            args.unshift('--disable-dev-shm-usage');
        }
    }
    process.chdir(root);
    await prepareLaunch(cli ? 'cli' : 'desktop');
    if (!args.some((arg) => arg === '--extensionTestsPath' || arg.startsWith('--extensionTestsPath='))) {
        args.unshift('--disable-extension=vscode.vscode-api-tests');
    }
    args.unshift('.');
    if (cli) {
        args.unshift('--inspect=5874', path.join(root, 'out/cli.js'));
    }
    const env = {
        ...process.env,
        NODE_ENV: 'development',
        VSCODE_DEV: '1',
        ELECTRON_ENABLE_LOGGING: '1',
        ELECTRON_ENABLE_STACK_DUMPING: '1',
        ...(cli ? { ELECTRON_RUN_AS_NODE: '1' } : { VSCODE_CLI: '1' })
    };
    const executable = electronExecutable();
    if (process.platform !== 'win32') {
        process.execve!(executable, [executable, ...args], env);
    }
    process.exitCode = await Bun.spawn([executable, ...args], { env, stdio: ['inherit', 'inherit', 'inherit'] }).exited;
}

if (import.meta.main) {
    await launchDesktop(false);
}
