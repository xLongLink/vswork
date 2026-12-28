/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { posix } from 'node:path';
import { packageImpact, type PackageConfig } from './packageImpact.ts';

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
	beforePackage?: unknown
): string | undefined {
	const groups = Object.entries(config.runEverything).map(([reason, globs]) => ({ reason, ...patterns(globs) }));
	for (const file of changed) {
		const group = groups.find(g => g.matches(file));
		if (group) {
			return `${group.reason} (${file})`;
		}
	}

	const affected = new Set<string>();
	if (changed.has('package.json')) {
		const after = files.has('package.json') ? JSON.parse(read('package.json')) : undefined;
		const impact = packageImpact(config.packages ?? {}, beforePackage, after);
		if (impact.runAll) {
			return impact.runAll;
		}
		for (const name of [...impact.packages, ...impact.installed].sort()) {
			if (config.packages?.toolchain?.includes(name)) {
				return `toolchain package '${name}'`;
			}
			affected.add(name);
		}
	}

	const modules = patterns(config.modules);
	const isModule = (file: string) => !/\.d\.[cm]?ts$/.test(file) && modules.matches(file);
	const isScript = (file: string) => /\.[cm]?[jt]s$/.test(file) && !file.endsWith('.d.ts');
	const scanner = new Bun.Transpiler({ loader: 'ts', trimUnusedImports: false, deadCodeElimination: false });
	if (affected.size || [...changed].some(file => isScript(file) && !isModule(file))) {
		const aliases = Object.keys(config.pathAliases ?? {});
		const exclusions = [...groups, ...Object.values(config.runEveryIntegrationTest).map(patterns)];
		const scripts = new Set([...files].filter(file => isScript(file) && groups.some(g => g.matches(file))));
		for (const file of scripts) {
			for (const { path } of scanner.scanImports(read(file))) {
				if (!path.startsWith('.')) {
					const name = path.split('/', path.startsWith('@') ? 2 : 1).join('/');
					if (affected.has(name) && !isBuiltin(name) && !path.includes('://') && !aliases.some(prefix => path.startsWith(prefix))) {
						return `test dependency package '${name}' (${file})`;
					}
					continue;
				}
				const target = resolveScript(posix.join(posix.dirname(file), path), files);
				if (!target || !isScript(target) || isModule(target) || exclusions.some(g => g.excludes(target))) {
					continue;
				}
				if (changed.has(target)) {
					return `test dependency (${file} loads ${target})`;
				}
				scripts.add(target);
			}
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
	const before =
		changed.includes('package.json') && (await Bun.$`git ls-tree ${base} -- package.json`.text())
			? await Bun.$`git show ${base + ':package.json'}`.json()
			: undefined;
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
