/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import minimatch from 'minimatch';
import config from '../../oxlint.config.ts';

function matchesAny(file: string, patterns: readonly string[] | undefined): boolean {
	return !!patterns?.some(pattern => minimatch(file, pattern, { dot: true }));
}

/**
 * Whether ignore patterns exclude a file, like in `.gitignore`: patterns apply in order, a pattern that matches a parent
 * folder ignores the files in it, and a pattern that starts with `!` includes a file again.
 */
function isIgnored(file: string, patterns: readonly string[]): boolean {
	const paths = file.split('/').map((_, index, segments) => segments.slice(0, index + 1).join('/'));
	let ignored = false;
	for (const pattern of patterns) {
		if (pattern.startsWith('!')) {
			ignored &&= !minimatch(file, pattern.slice(1), { dot: true });
		} else {
			ignored ||= paths.some(path => minimatch(path, pattern, { dot: true }));
		}
	}
	return ignored;
}

/**
 * Returns the rules enabled for a file relative to the repository root as
 * `[severity, ...options]`, or `undefined` when the configuration ignores the file. The overrides apply in order, and
 * an entry with only a severity keeps the options of an earlier one.
 */
export function getRepositoryFileRules(file: string): Record<string, readonly unknown[]> | undefined {
	if (isIgnored(file, config.ignorePatterns ?? [])) {
		return undefined;
	}
	const rules: Record<string, readonly unknown[]> = {};
	for (const override of config.overrides ?? []) {
		if (!matchesAny(file, override.files) || matchesAny(file, override.excludeFiles)) {
			continue;
		}
		for (const [rule, entry] of Object.entries(override.rules ?? {})) {
			const [severity, ...options] = Array.isArray(entry) ? entry : [entry];
			rules[rule] = [severity, ...(options.length ? options : (rules[rule]?.slice(1) ?? []))];
		}
	}
	return rules;
}
