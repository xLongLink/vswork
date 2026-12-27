/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const bun = path.join(path.dirname(createRequire(import.meta.url).resolve('bun/package.json')), 'bin', 'bun.exe');

export function checkFormatting(paths: readonly string[], input?: Buffer): boolean {
	let valid = true;
	for (let start = 0; start < paths.length;) {
		// Leave space for the executable and quoting on Windows.
		let end = start;
		let length = 0;
		while (end < paths.length && length < 24_000) {
			length += paths[end++].length + 3;
		}
		const args = input ? ['--stdin-filepath', paths[start]] : paths.slice(start, end);
		const result = spawnSync(bun, ['fmt', '--check', '--no-error-on-unmatched-pattern', ...args], {
			cwd: root, input, encoding: 'utf8', windowsHide: true
		});
		if (result.error || result.status === null || result.status > 1) {
			throw result.error ?? new Error(result.stderr || `bun fmt failed: ${result.signal ?? result.status}`);
		}
		if (result.status !== 0) {
			valid = false;
			console.error(input ? paths[start] : result.stdout.trim());
		}
		start = end;
	}
	return valid;
}
