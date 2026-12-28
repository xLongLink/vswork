/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

import { $ } from 'bun';

import { watchBuild } from '../../../build/lib/watchBuild.ts';

const cli = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const command = args[0]?.startsWith('-') ? 'build' : (args.shift() ?? 'build');
if (!['build', 'check', 'test', 'clippy'].includes(command)) {
    throw new Error(`Unknown CLI command: ${command}`);
}
const watch = command === 'build' && args.includes('--watch');
const release = command === 'build' && args.includes('--release');
const target = path.join(cli, 'target');
const openssl = path.join(cli, 'openssl', 'package');
const platform = process.platform === 'win32' ? 'windows-static' : process.platform === 'darwin' ? 'osx' : 'linux';
const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'arm' && platform === 'linux' ? 'arm' : 'x64';
const libraries = path.join(openssl, 'out', `${arch}-${platform}`);

async function runCargo() {
    const env = existsSync(libraries) ? { OPENSSL_DIR: libraries, ...process.env } : process.env;
    const flags = watch ? args.filter((arg) => arg !== '--watch') : args;
    const targetArgs = release ? ['--target-dir', target] : [];
    const cargo = $`cargo ${command} --locked ${targetArgs} ${flags}`.cwd(cli).env(env);
    await (command === 'build' ? cargo.quiet() : cargo);
    if (release) {
        const output = path.resolve(cli, '../../dist/cli');
        const binary = process.platform === 'win32' ? 'code.exe' : 'code';
        await mkdir(output, { recursive: true });
        await copyFile(path.join(target, 'release', binary), path.join(output, binary));
        console.log(`Built ${path.join(output, binary)}`);
    }
}

async function runCli() {
    try {
        await runCargo();
    } catch (error) {
        if (
            existsSync(libraries) ||
            !(error instanceof $.ShellError) ||
            !error.stderr.includes('Could not find directory of OpenSSL installation')
        ) {
            throw error;
        }
        const { materializeNpmPackageVersion } = await import('../../../build/lib/npmPackage.ts');
        await materializeNpmPackageVersion(
            '@vscode/openssl-prebuilt',
            '0.0.11',
            openssl,
            'sha512-rjiSXtuQFN9zvvsUiouSynrK59cXrdQaOY/2D3dk6NWjYoSrI2Q4YfQAYNmNp/YunevGN2tTxQlI7k842HidkA=='
        );
        await runCargo();
    }
}

if (import.meta.main) {
    await (watch ? watchBuild(path.join(cli, 'src'), runCli) : runCli());
}
