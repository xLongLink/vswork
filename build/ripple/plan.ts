/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { dependencyImpact, runnerImpact, runnerScripts, type PackageConfig, type RunnerRoot } from './packageImpact.ts';

interface Config {
	modules: string[];
	runEverything: Record<string, string[]>;
	runEveryIntegrationTest: Record<string, string[]>;
	packages?: PackageConfig;
	pathAliases?: Record<string, string>;
}

function patterns(globs: string[]) {
	const include = globs.filter(g => !g.startsWith('!')).map(g => new Bun.Glob(g));
	const exclude = globs.filter(g => g.startsWith('!')).map(g => new Bun.Glob(g.slice(1)));
	return {
		matches: (file: string) => include.some(g => g.match(file)) && !exclude.some(g => g.match(file)),
		excludes: (file: string) => exclude.some(g => g.match(file))
	};
}

function resolveScript(file: string, files: Set<string>) {
	const candidates = file.endsWith('.js')
		? [file.slice(0, -3) + '.ts', file.slice(0, -3) + '.tsx', file]
		: file.endsWith('.mjs')
			? [file.slice(0, -4) + '.mts', file]
			: [file, `${file}.ts`, `${file}/index.ts`, `${file}.js`];
	return candidates.find(candidate => files.has(candidate));
}

// Only short-circuit to the full suite. A narrower selection needs Ripple's base and head declaration graphs.
export function fullSuiteReason(
	config: Config,
	changed: Set<string>,
	files: Set<string>,
	read: (file: string) => string,
	base: Record<string, string> = {}
): string | undefined {
	const groups = Object.keys(config.runEverything)
		.sort()
		.map(reason => ({ reason, ...patterns(config.runEverything[reason]) }));
	for (const file of changed) {
		const group = groups.find(g => g.matches(file));
		if (group) {
			return `${group.reason} (${file})`;
		}
	}

	const packages = { ...config.packages, aliases: Object.keys(config.pathAliases ?? {}) };
	const impact = dependencyImpact(packages, {
		before: base['package.json'],
		after: changed.has('package.json') && files.has('package.json') ? read('package.json') : undefined,
		lockChanged: changed.has('package-lock.json'),
		lockBefore: base['package-lock.json'],
		lockAfter: (changed.has('package.json') || changed.has('package-lock.json')) && files.has('package-lock.json') ? read('package-lock.json') : undefined
	});
	if (impact.runAll) {
		return impact.runAll;
	}

	const modules = patterns(config.modules);
	const isModule = (file: string) => !/\.d\.[cm]?ts$/.test(file) && modules.matches(file);
	const isScript = (file: string) => /\.[cm]?[jt]s$/.test(file) && !file.endsWith('.d.ts');
	const scanner = new Bun.Transpiler({ loader: 'ts', trimUnusedImports: true, deadCodeElimination: false });
	if (impact.packages.length || [...changed].some(file => isScript(file) && !isModule(file))) {
		const exclusions = [...groups, ...Object.values(config.runEveryIntegrationTest).map(patterns)];
		const roots: RunnerRoot[] = [];
		for (const file of files) {
			const group = isScript(file) && groups.find(g => g.matches(file));
			if (group) {
				roots.push({ path: file, group: group.reason, scope: 'all' });
			}
		}
		const scan = (file: string) => {
			const imports: string[] = [];
			const targets: string[] = [];
			for (const { path } of scanner.scanImports(read(file))) {
				if (!path.startsWith('.')) {
					imports.push(path);
					continue;
				}
				const target = resolveScript(posix.join(posix.dirname(file), path), files);
				if (target && isScript(target) && !isModule(target) && !exclusions.some(g => g.excludes(target))) {
					targets.push(target);
				}
			}
			return { imports, targets };
		};
		const walk = runnerScripts(roots);
		let batch = walk.next();
		while (!batch.done) {
			batch = walk.next(batch.value.map(scan));
		}
		const { runAll } = runnerImpact(packages, impact, batch.value, changed);
		if (runAll) {
			return runAll;
		}
	}

	// A module with unknown dependencies makes selective testing unsafe.
	for (const file of files) {
		if (isModule(file)) {
			const source = read(file);
			try {
				scanner.scanImports(source);
			} catch {
				return `parse error (${file})`;
			}
		}
	}
}

if (import.meta.main) {
	const config = Bun.JSONC.parse(await Bun.file(import.meta.dir + '/vscode.jsonc').text()) as Config;
	const base = process.argv[2];
	const changed = (await Bun.$`git diff --name-only --no-renames -z ${base} HEAD --`.text()).split('\0').filter(Boolean);
	const files = (await Bun.$`git ls-files -z`.text()).split('\0').filter(Boolean);
	const before: Record<string, string> = {};
	for (const file of ['package.json', 'package-lock.json']) {
		if (changed.includes(file) && (await Bun.$`git ls-tree ${base} -- ${file}`.text())) {
			before[file] = await Bun.$`git show ${base + ':' + file}`.text();
		}
	}
	const reason = fullSuiteReason(config, new Set(changed), new Set(files), file => readFileSync(file, 'utf8'), before);
	if (reason) {
		console.log(`Running all unit and integration tests: ${reason}`);
		if (process.env.GITHUB_STEP_SUMMARY) {
			appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Running all unit and integration tests: ${reason}\n`);
		}
	} else {
		console.log('Declaration analysis required');
	}
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `semantic=${!reason}\n`);
	}
}
