/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { materializeNpmPackageVersion } from '../lib/npmPackage.ts';
import { watchBuild } from '../lib/watchBuild.ts';
import * as task from '../lib/task.ts';

const cli = path.resolve(import.meta.dirname, '../../src/cli');
const openssl = path.join(cli, 'openssl', 'package');
const platform = process.platform === 'win32' ? 'windows-static-md' : process.platform === 'darwin' ? 'osx' : 'linux';
const arch = process.arch === 'arm64' ? 'arm64' : process.arch === 'arm' && platform === 'linux' ? 'arm' : 'x64';
const libraries = path.join(openssl, 'out', `${arch}-${platform}`);

async function build() {
	await promisify(execFile)('cargo', ['--color', 'always', 'build'], {
		cwd: cli,
		env: existsSync(libraries) ? { OPENSSL_DIR: libraries, ...process.env } : process.env,
		maxBuffer: 16 * 1024 * 1024
	});
}

async function compileCli() {
	try {
		await build();
	} catch (error) {
		if (existsSync(libraries) || !String(error).includes('Could not find directory of OpenSSL installation')) {
			throw error;
		}
		await materializeNpmPackageVersion(
			'@vscode/openssl-prebuilt',
			'0.0.11',
			openssl,
			'sha512-rjiSXtuQFN9zvvsUiouSynrK59cXrdQaOY/2D3dk6NWjYoSrI2Q4YfQAYNmNp/YunevGN2tTxQlI7k842HidkA=='
		);
		await build();
	}
}

const watchCli = () => watchBuild(path.join(cli, 'src'), compileCli);

if (import.meta.main) {
	await (process.argv.includes('--watch') ? watchCli() : compileCli());
} else {
	task.task('compile-cli', compileCli);
	task.task('watch-cli', watchCli);
}
