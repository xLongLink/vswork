/* SPDX-License-Identifier: MIT */

import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import minimist from 'minimist';
import { hygiene, hygieneFiles } from '../hygiene.ts';
import { checkNoNewJavaScriptFiles, getChangedFilesScope, getHygieneScope } from '../lib/changedFiles.ts';

function readManifest(file: string) {
	return JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../..', file), 'utf8'));
}

export function checkPackages() {
	const base: string | undefined = minimist(process.argv.slice(2), { string: ['changed-since'] })['changed-since'];
	if (base !== undefined && !base) {
		throw new Error('--changed-since requires a git revision.');
	}
	const root = readManifest('package.json');
	for (const file of ['build/runtimes/server/package.json', 'build/runtimes/web/package.json', 'build/package.json']) {
		const manifest = readManifest(file);
		for (const group of ['dependencies', 'devDependencies']) {
			for (const [name, version] of Object.entries(manifest[group] ?? {})) {
				const expected = root[group]?.[name];
				if (expected && expected !== version && !(file === 'build/package.json' && name === 'glob')) {
					throw new Error(`The dependency ${name} in '${file}' (${version}) is different than in the root package.json (${expected})`);
				}
			}
		}
	}
	checkNoNewJavaScriptFiles(base);
	return base;
}

export async function runHygiene() {
	const base = checkPackages();
	const scope = base ? getChangedFilesScope(base, getHygieneScope) : undefined;
	if (scope?.kind === 'full') {
		console.log(`Hygiene: checking the full repository because ${scope.reason}.`);
	} else if (scope) {
		console.log(`Hygiene: checking ${scope.files.length} file${scope.files.length === 1 ? '' : 's'} (${scope.reason}).`);
	}
	const input = scope?.kind === 'files' ? hygieneFiles(scope.files) : undefined;
	await once(hygiene(input, false), 'end');
}

if (import.meta.main) {
	runHygiene().catch(error => {
		console.error(error);
		process.exitCode = 1;
	});
}
