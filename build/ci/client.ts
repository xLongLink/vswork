/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getGitCommitDate } from '../lib/date.ts';
import { mapWithConcurrency, transpileFile } from '../next/transpile.ts';

// Only reuse an output tree for edits to existing TypeScript modules.
const manifest = '.build/client-files.json';
const previous = new Map<string, string>(existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : []);
const current = new Map<string, string>();
const index = execFileSync('git', ['ls-files', '-s', '-z', '--', 'src'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
for (const entry of index.split('\0').filter(Boolean)) {
	const tab = entry.indexOf('\t');
	current.set(entry.slice(tab + 1), entry.slice(0, tab));
}
const changed = [...current.keys()].filter(file => current.get(file) !== previous.get(file));
const output = (file: string) => resolve(file.replace(/^src\//, 'out/').replace(/\.ts$/, '.js'));
if (existsSync('out/date') && current.size === previous.size && changed.every(file =>
	previous.has(file) && file.endsWith('.ts') && !file.endsWith('.d.ts') && existsSync(output(file))
)) {
	console.log(`Transpiling ${changed.length} changed modules`);
	writeFileSync('out/date', getGitCommitDate());
	await mapWithConcurrency(changed, 32, file => transpileFile(resolve(file), output(file)));
} else {
	execFileSync('pnpm', ['run', 'gulp', 'transpile-client-esbuild'], { stdio: 'inherit' });
}
writeFileSync(manifest, JSON.stringify([...current]));
