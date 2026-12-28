/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isBuiltin } from 'node:module';

const metadata = new Set(['description', 'repository', 'bugs', 'homepage', 'author', 'license', 'private', 'funding', 'keywords']);
const dependencies = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides']);

export interface PackageConfig {
	testScripts?: string[];
	ignoredFields?: string[];
	toolchain?: string[];
}

function fields(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function changes(before: Record<string, unknown>, after: Record<string, unknown>) {
	return [...new Set([...Object.keys(before), ...Object.keys(after)])]
		.filter(key => !Object.hasOwn(before, key) || !Object.hasOwn(after, key) || !Bun.deepEquals(before[key], after[key]))
		.sort();
}

function packageImpact(config: PackageConfig, files: PackageFiles) {
	const a = parse(files.before);
	const b = parse(files.after);
	const packages = new Set<string>();
	const installed = new Set<string>();
	let packageJson = false;
	let runAll: string | undefined;
	for (const key of changes(a, b)) {
		if (key === 'scripts') {
			const script = changes(fields(a[key]), fields(b[key])).find(
				name => config.testScripts?.includes(name) || config.testScripts?.includes(name.replace(/^(pre|post)/, ''))
			);
			if (script) {
				runAll = `package.json script '${script}'`;
			}
		} else if (key === 'allowScripts') {
			for (const specifier of changes(fields(a[key]), fields(b[key]))) {
				const version = specifier.indexOf('@', 1);
				installed.add(version < 0 ? specifier : specifier.slice(0, version));
			}
		} else if (dependencies.has(key)) {
			packageJson = true;
			for (const name of changes(fields(a[key]), fields(b[key]))) {
				packages.add(name);
			}
		} else if (!metadata.has(key) && !config.ignoredFields?.includes(key)) {
			packageJson = true;
		}
	}
	return { packages, installed, packageJson, runAll };
}

interface PackageFiles {
	before?: string;
	after?: string;
	lockChanged?: boolean;
	lockBefore?: string;
	lockAfter?: string;
}

function parse(text?: string): Record<string, unknown> {
	try {
		return text ? fields(JSON.parse(text)) : {};
	} catch {
		return {};
	}
}

function packageName(path: string) {
	const prefix = 'node_modules/';
	const index = path.lastIndexOf(prefix);
	return index < 0 ? undefined : path.slice(index + prefix.length);
}

function resolution(packages: Record<string, unknown>, path: string) {
	if (!Object.hasOwn(packages, path)) {
		return undefined;
	}
	const { version, resolved, integrity } = fields(packages[path]);
	return [version ?? null, resolved ?? null, integrity ?? null];
}

function addDependents(entries: Record<string, unknown>, dependents: Map<string, Set<string>>) {
	for (const [path, entry] of Object.entries(entries)) {
		const name = packageName(path);
		if (name === undefined) {
			continue;
		}
		const pkg = fields(entry);
		for (const key of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
			for (const dep of Object.keys(fields(pkg[key]))) {
				let parents = dependents.get(dep);
				if (!parents) {
					parents = new Set();
					dependents.set(dep, parents);
				}
				parents.add(name);
			}
		}
	}
}

export function dependencyImpact(config: PackageConfig, files: PackageFiles) {
	const { packages, installed, packageJson, runAll } = packageImpact(config, files);
	const after = files.lockChanged || installed.size ? fields(parse(files.lockAfter).packages) : {};
	const before = fields(parse(files.lockBefore).packages);
	if (files.lockChanged) {
		for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
			const name = packageName(path);
			if (name !== undefined && !Bun.deepEquals(resolution(before, path), resolution(after, path))) {
				installed.add(name);
			}
		}
	}
	// Only installation changes propagate. Removed edges can still lead to affected consumers.
	if (installed.size) {
		const dependents = new Map<string, Set<string>>();
		addDependents(before, dependents);
		addDependents(after, dependents);
		for (const name of installed) {
			packages.add(name);
			for (const parent of dependents.get(name) ?? []) {
				installed.add(parent);
			}
		}
	}
	return { packages: [...packages].sort(), packageJson, runAll };
}

export interface RunnerScript {
	path: string;
	group: string;
	scope: 'all' | 'integration';
	loadedBy?: string;
	imports: string[];
}

interface RunnerConfig extends PackageConfig {
	aliases?: string[];
	builtins?: string[];
}

function runnerPackage(specifier: string, config: RunnerConfig) {
	if (/^(?:[./]|node:)|:\/\//.test(specifier) || config.aliases?.some(prefix => specifier.startsWith(prefix))) {
		return;
	}
	const [first, second] = specifier.split('/', 2);
	const name = first.startsWith('@') ? second && `${first}/${second}` : first;
	return name && !(config.builtins?.includes(name) ?? isBuiltin(name)) ? name : undefined;
}

export function runnerImpact(config: RunnerConfig, impact: ReturnType<typeof dependencyImpact>, scripts: Iterable<RunnerScript>, changed: Set<string>) {
	const packages = new Map<string, { scope: RunnerScript['scope']; reason: string }>();
	let runAll: string | undefined;
	let runAllIntegration: string | undefined;
	// Both scanners visit all-test roots and their dependencies before integration-only roots.
	for (const script of scripts) {
		if (script.loadedBy && changed.has(script.path)) {
			const reason = `${script.group} (${script.loadedBy} loads ${script.path})`;
			if (script.scope === 'all') {
				runAll ??= reason;
			} else {
				runAllIntegration ??= reason;
			}
		}
		for (const specifier of script.imports) {
			const name = runnerPackage(specifier, config);
			if (name && !packages.has(name)) {
				packages.set(name, { scope: script.scope, reason: `${script.group} package '${name}' (${script.path})` });
			}
		}
	}
	if (process.env.RIPPLE_DEBUG !== undefined && impact.packages.length) {
		for (const reason of [...packages.values()].map(entry => entry.reason).sort()) {
			console.error(reason);
		}
	}
	runAll ??= impact.runAll;
	for (const name of impact.packages) {
		if (config.toolchain?.includes(name)) {
			runAll ??= `toolchain package '${name}'`;
		}
		const runner = packages.get(name);
		if (runner?.scope === 'all') {
			runAll ??= runner.reason;
		} else if (runner) {
			runAllIntegration ??= runner.reason;
		}
	}
	return { ...impact, runAll, runAllIntegration };
}

if (import.meta.main) {
	const { config, files, scripts, changed } = await Bun.stdin.json();
	console.log(JSON.stringify(runnerImpact(config, dependencyImpact(config, files), scripts, new Set(changed))));
}
