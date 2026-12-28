/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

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

export function packageImpact(config: PackageConfig, before: unknown, after: unknown) {
	const a = fields(before);
	const b = fields(after);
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
	return { packages: [...packages], installed: [...installed], packageJson, runAll };
}

if (import.meta.main) {
	const { config, before, after } = await Bun.stdin.json();
	console.log(JSON.stringify(packageImpact(config, before, after)));
}
