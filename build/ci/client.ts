/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { hash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { getGitCommitDate } from '../lib/date.ts';
import { browserLibraries } from '../npm/browserLibraries.ts';
import { applyIncrementalClientChanges } from '../next/transpile.ts';

const manifest = '.build/client-files.json';
const previous = new Map<string, string>(existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : []);
const isClientFile = (file: string) => file.startsWith('src/') && !file.endsWith('/') && !file.includes('/.') && !file.includes('/node_modules/');
const current = new Map<string, string>();
const index = execFileSync('git', ['ls-files', '-s', '-z', '--', 'src'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
for (const entry of index.split('\0').filter(Boolean)) {
	const tab = entry.indexOf('\t');
	const file = entry.slice(tab + 1);
	if (isClientFile(file)) {
		current.set(file, entry.slice(0, tab));
	}
}
for (const entry of browserLibraries) {
	const file = `${entry}.js`;
	current.set(file, hash('sha256', readFileSync(file)));
}
if (previous.size && existsSync('out/date') && [...previous.keys()].every(isClientFile)) {
	const changed = [...current.keys()].filter(file => current.get(file) !== previous.get(file));
	for (const file of previous.keys()) {
		if (!current.has(file)) {
			changed.push(file);
		}
	}
	console.log(`Updating ${changed.length} client files`);
	await applyIncrementalClientChanges(process.cwd(), 'out', changed);
	writeFileSync('out/date', getGitCommitDate());
} else {
	execFileSync('pnpm', ['run', 'gulp', 'transpile-client-esbuild'], { stdio: 'inherit' });
}
writeFileSync(manifest, JSON.stringify([...current]));
