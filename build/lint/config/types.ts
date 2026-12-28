/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type Severity = 'off' | 'warn' | 'error' | 0 | 1 | 2;

export interface LintOverride {
	files: string[];
	excludeFiles?: string[];
	rules: Record<string, Severity | [Severity, ...unknown[]]>;
}

export interface LintConfig {
	options: { reportUnusedDisableDirectives: Severity };
	ignorePatterns: readonly string[];
	jsPlugins: { name: string; specifier: string }[];
	overrides: LintOverride[];
}
