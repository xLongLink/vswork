/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const inputs = execFileSync('git', ['ls-files', '-s', '-z', '--',
	'*package.json', '*pnpm-lock.yaml', '*pnpm-workspace.yaml', '*.npmrc', '*.pnpmfile.mjs',
	'*.patch', 'build/npm', 'build/checksums', 'build/lib/electron*', 'extensions/copilot/script',
	'.github/actions/prepare-linux', 'build/ci/installKey.ts'
], { encoding: 'utf8' });

const hash = createHash('sha256').update(process.version);
for (const entry of inputs.split('\0').filter(Boolean)) {
	const file = entry.slice(entry.indexOf('\t') + 1);
	if (entry.startsWith('100644 ') && /^(?:extensions\/[^/]+\/)?package\.json$/.test(file)) {
		const manifest = JSON.parse(readFileSync(file, 'utf8'));
		const scripts = Object.keys(manifest.scripts ?? {});
		const hooks = scripts.filter(name => /^(pre|post)?(install|prepare)$/.test(name));
		if (file === 'package.json' && hooks.every(name => (name === 'preinstall' || name === 'postinstall') && manifest.scripts[name] === `node build/npm/${name}.ts`)) {
			// Only the known root hooks are independent of test, watch and performance commands.
			for (const name of scripts) {
				if (/^(test|watch|perf|lint)(?:$|[:-])/.test(name)) {
					delete manifest.scripts[name];
				}
			}
		} else if (file !== 'package.json' && hooks.length === 0) {
			delete manifest.scripts;
		}
		hash.update(file).update('\0').update(JSON.stringify(manifest));
	} else {
		hash.update(entry);
	}
	hash.update('\0');
}
console.log(hash.digest('hex'));
