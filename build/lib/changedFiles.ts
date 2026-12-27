/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import minimatch from 'minimatch';
import path from 'path';
import { lintFilter } from '../filters.ts';

const root = path.dirname(path.dirname(import.meta.dirname));

/**
 * A file that a change adds, modifies or deletes. The path is relative to the repository root.
 */
export interface IChangedFile {
	readonly path: string;
	readonly deleted: boolean;
}

/**
 * The files a check covers: every file, or only the listed ones.
 */
export type CheckScope =
	| { readonly kind: 'full'; readonly reason: string }
	| { readonly kind: 'files'; readonly files: readonly string[]; readonly reason: string };

/**
 * Files that configure or implement the lint rules for every file, so changing one lints the full repository. Entries
 * ending in `/` match a folder; other entries match a file.
 */
const lintFullCheckPaths = [
	// Read by oxlint.config.ts.
	'build/lint/',
	'build/bun.lock',
	// The plugin and parser versions. local/code-amd-node-module also reads package.json.
	'package.json',
	'bun.lock',
	// Read by local/code-translation-remind.
	'build/lib/i18n.resources.json',
	'build/filters.ts',
	'build/lib/changedFiles.ts',
	// Run oxlint.
	'build/oxlint.ts',
];

const lintConfigFile = /(^|\/)(oxlint\.config\.[cm]?[jt]s|\.oxlintrc\.json)$/;

/**
 * Extensions that oxlint checks with type information. A change to one file can
 * change the type-aware results in other files, so a change to these extensions lints all of their files.
 */
export const typeAwareLintFolders = [
	'src/extensions/markdown-language-features/',
	'src/extensions/mermaid-markdown-features/',
	'src/extensions/pdf-preview/',
	'src/extensions/simple-browser/',
	'src/extensions/typescript-language-features/',
];

/** Files that the type information of the type-aware extensions depends on. */
const typeAwareLintInputs = [
	...typeAwareLintFolders,
	'src/vscode-dts/',
	'src/extensions/tsconfig.base.json',
	'src/extensions/package.json',
	// The versions of the extensions' dependencies, and of the TypeScript and typescript-eslint that
	// run the type-aware lint.
	'bun.lock',
];

/**
 * Files that configure or implement the hygiene checks, so changing one checks the full repository.
 * Entries ending in `/` match a folder; other entries match a file.
 */
const hygieneFullCheckPaths = [
	'build/hygiene.ts',
	'build/ci/hygiene.ts',
	'build/tasks/hygiene.ts',
	'build/filters.ts',
	'build/lib/formatter.ts',
	'bunfig.toml',
	'.editorconfig',
	'build/stylelint.ts',
	'build/lib/stylelint/',
	'package.json',
	'bun.lock',
	'build/lib/changedFiles.ts',
];

function matchesAny(file: string, paths: readonly string[]): boolean {
	return paths.some(p => p.endsWith('/') ? file.startsWith(p) : file === p);
}

/**
 * Creates a predicate for an ordered list of globs: a path matches when the last glob that matches it is
 * not negated. Dot folders match, like they do when ESLint expands the same globs.
 */
export function createGlobFilter(globs: readonly string[], dot = true): (file: string) => boolean {
	const matchers = globs.map(glob => {
		const negated = glob.startsWith('!');
		return { negated, matcher: new minimatch.Minimatch(negated ? glob.slice(1) : glob, { dot }) };
	});
	return file => {
		let matched = false;
		for (const { negated, matcher } of matchers) {
			if (matched === negated && matcher.match(file)) {
				matched = !negated;
			}
		}
		return matched;
	};
}

const isLintTarget = createGlobFilter(lintFilter);

export function checkNoNewJavaScriptFiles(base?: string): void {
	const patterns = ['*.js', '*.cjs', '*.mjs'];
	const added = git(['diff', '--find-renames=100%', '--diff-filter=A', '--name-only', '-z', ...(base ? [base, 'HEAD'] : ['--cached', 'HEAD']), '--', ...patterns]);
	const untracked = base ? '' : git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...patterns]);
	const files = (added + untracked).split('\0').filter(Boolean);
	if (files.length) {
		throw new Error(`New JavaScript files are not allowed. Use TypeScript instead:\n${files.join('\n')}`);
	}
}

function git(args: readonly string[]): string {
	const result = Bun.spawnSync(['git', ...args], { cwd: root });
	if (!result.success) {
		throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString().trim()}`);
	}
	return result.stdout.toString();
}

// Leave room for flags and quoting within the Windows command line limit.
export function splitFiles(files: readonly string[], maxLength = 24000): string[][] {
	const batches: string[][] = [];
	let length = 0;
	for (const file of files) {
		if (!length || length + file.length + 3 > maxLength) {
			batches.push([]);
			length = 0;
		}
		batches[batches.length - 1].push(file);
		length += file.length + 3;
	}
	return batches;
}

/**
 * Parses the output of `git diff --name-status --no-renames -z`.
 */
export function parseNameStatus(output: string): IChangedFile[] {
	const fields = output.split('\0');
	const files: IChangedFile[] = [];
	for (let i = 0; i + 1 < fields.length && fields[i]; i += 2) {
		files.push({ path: fields[i + 1], deleted: fields[i] === 'D' });
	}
	return files;
}

/**
 * Lists the files that differ between `base` and `HEAD`. A rename is listed as a deletion and an addition, so the
 * checks see both paths.
 */
export function getChangedFiles(base: string): IChangedFile[] {
	return parseNameStatus(git(['diff', '--name-status', '--no-renames', '-z', base, 'HEAD', '--']));
}

function listTrackedFiles(folders: readonly string[]): string[] {
	return git(['ls-files', '-z', '--', ...folders]).split('\0').filter(file => !!file);
}

/**
 * Returns the files oxlint needs to check for the given changes, or the full scope when a change can affect the
 * results of unchanged files.
 */
export function getLintScope(changes: readonly IChangedFile[], listFiles: (folders: readonly string[]) => readonly string[] = listTrackedFiles): CheckScope {
	const fullCheckChange = changes.find(change => lintConfigFile.test(change.path) || matchesAny(change.path, lintFullCheckPaths));
	if (fullCheckChange) {
		return { kind: 'full', reason: `${fullCheckChange.path} changed` };
	}

	const files = new Set(changes.filter(change => !change.deleted).map(change => change.path));
	let reason = 'changed files';
	const typeAwareChange = changes.find(change => matchesAny(change.path, typeAwareLintInputs));
	if (typeAwareChange) {
		listFiles(typeAwareLintFolders).forEach(file => files.add(file));
		reason = `changed files, plus the extensions linted with type information because ${typeAwareChange.path} changed`;
	}

	return { kind: 'files', files: Array.from(files).filter(isLintTarget).sort(), reason };
}

/**
 * Returns the files the hygiene checks need to check for the given changes, or the full scope when the checks
 * themselves change.
 */
export function getHygieneScope(changes: readonly IChangedFile[]): CheckScope {
	const fullCheckChange = changes.find(change => matchesAny(change.path, hygieneFullCheckPaths));
	if (fullCheckChange) {
		return { kind: 'full', reason: `${fullCheckChange.path} changed` };
	}

	return { kind: 'files', files: changes.filter(change => !change.deleted).map(change => change.path).sort(), reason: 'changed files' };
}

/**
 * Returns the scope of a check for the files that changed between `base` and `HEAD`. Falls back to the full scope
 * when git cannot list the changes, for example when a shallow clone does not contain `base`.
 */
export function getChangedFilesScope(base: string, getScope: (changes: readonly IChangedFile[]) => CheckScope): CheckScope {
	let changes: IChangedFile[];
	try {
		changes = getChangedFiles(base);
	} catch (error) {
		return { kind: 'full', reason: `the files changed since ${base} could not be listed: ${error instanceof Error ? error.message : String(error)}` };
	}
	return getScope(changes);
}
