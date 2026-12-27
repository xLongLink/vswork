/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const destination = resolve(process.argv[2], 'extensions/git/dist');
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], {
	cwd: import.meta.dirname, encoding: 'utf8'
}));
const notices = [];
for (const pkg of metadata.packages) {
	if (!pkg.source) {
		continue;
	}
	const directory = dirname(pkg.manifest_path);
	const files = readdirSync(directory).filter(file => /^license(-mit|-unicode)?$/i.test(file));
	const licenses = files.map(file => readFileSync(join(directory, file), 'utf8'));
	if (!licenses.length && pkg.repository?.startsWith('https://github.com/napi-rs/napi-rs')) {
		licenses.push(readFileSync(new URL('./node_modules/@napi-rs/cli/LICENSE', import.meta.url), 'utf8'));
	}
	if (!licenses.length) {
		throw new Error(`Missing license for ${pkg.name}`);
	}
	notices.push(`${pkg.name} ${pkg.version}\n${licenses.join('\n')}`);
}
writeFileSync(join(destination, 'worktree.NOTICES.txt'), notices.join('\n\n'));
const addon = join(destination, 'worktree.node');
copyFileSync(new URL('./dist/worktree.node', import.meta.url), addon);
if (typeof createRequire(import.meta.url)(addon).selectPaths !== 'function') {
	throw new Error(`Invalid worktree addon: ${addon}`);
}
