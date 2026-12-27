/* SPDX-License-Identifier: MIT */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { workspaceMembers, separateRoots } from '../npm/dirs.ts';
import { getElectronVersion } from '../lib/electronVersion.ts';

const inputs = execFileSync('git', ['ls-files', '-s', '-z', '--',
	'*package.json', '*bun.lock', '*bunfig.toml', '*.npmrc',
	'*.patch', 'build/npm', 'build/checksums', 'build/lib/electron*', 'build/lib/toolchain.ts',
	'build/ci/installKey.ts'
], { encoding: 'utf8' });

const { packageManager } = JSON.parse(readFileSync('package.json', 'utf8'));
const hashes = new Map(['root', ...separateRoots].map(name => [name, createHash('sha256').update(`${process.version}:${packageManager}:${name}\0`)]));
const manifests = new Set(workspaceMembers.map(dir => dir ? `${dir}/package.json` : 'package.json'));
for (const entry of inputs.split('\0').filter(Boolean)) {
	const file = entry.slice(entry.indexOf('\t') + 1);
	if (file.startsWith('build/artcraft/patches/')) {
		continue;
	}
	const shared = file.startsWith('build/npm/') || file.startsWith('build/lib/') || file.startsWith('build/checksums/') ||
		file === 'build/ci/installKey.ts' || file === '.npmrc' || file.endsWith('.patch');
	const owner = separateRoots.find(dir => file.startsWith(`${dir}/`)) ?? 'root';
	let value = entry;
	if (entry.startsWith('100644 ') && manifests.has(file)) {
		const manifest = JSON.parse(readFileSync(file, 'utf8'));
		const scripts = Object.keys(manifest.scripts ?? {});
		const hooks = scripts.filter(name => /^(pre|post)?(install|prepare)$/.test(name));
		if (file === 'package.json' && hooks.every(name => name === 'postinstall' && manifest.scripts[name] === 'node build/npm/postinstall.ts')) {
			// Only the known root hooks are independent of these commands.
			for (const name of scripts) {
				if (/^(test|smoketest|watch|perf|lint|task)(?:$|[:-])/.test(name)) {
					delete manifest.scripts[name];
					}
				}
				if (!Object.keys(manifest.scripts ?? {}).length) {
					delete manifest.scripts;
				}
		} else if (file !== 'package.json' && hooks.length === 0) {
			delete manifest.scripts;
		}
		value = `${file}\0${JSON.stringify(manifest)}`;
	}
	for (const [name, hash] of hashes) {
		if (shared || name === owner) {
			hash.update(value).update('\0');
		}
	}
}
// Bump the archive version for incompatible install or packing changes in prepare-linux.
for (const [name, hash] of hashes) {
	console.log(`${name}=installed-v2-ubuntu24-${process.arch}-${name}-${hash.digest('hex')}`);
}
const { electronVersion, msBuildId } = getElectronVersion();
console.log(`electron=${electronVersion}-${msBuildId}`);
