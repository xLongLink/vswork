/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { checkNoNewJavaScriptFiles, getChangedFilesScope, getLintScope, typeAwareLintFolders } from './lib/changedFiles.ts';

const root = path.dirname(import.meta.dirname);
const api = 'src/vscode-dts/vscode.d.ts';
const run = promisify(execFile);
const bunEnv = { ...process.env, VSWORK_BUN_LINT: '1' };

interface Diagnostic {
	readonly message: string;
	readonly code?: string;
	readonly severity: string;
	readonly filename: string;
	readonly labels?: readonly { readonly span: { readonly line: number; readonly column: number } }[];
}

export function toEslintRuleId(code: string | undefined): string | undefined {
	const match = code && /^(.+)\((.+)\)$/.exec(code);
	if (!match) {
		return code || undefined;
	}
	const [, plugin, rule] = match;
	switch (plugin) {
		case 'eslint': return rule;
		case 'typescript': return `@typescript-eslint/${rule}`;
		default: return `${plugin}/${rule}`;
	}
}

export function formatCompact(diagnostics: readonly Diagnostic[], cwd: string): string {
	const lines = diagnostics.map(diagnostic => {
		const { line, column } = diagnostic.labels?.[0]?.span ?? { line: 0, column: 0 };
		const rule = toEslintRuleId(diagnostic.code);
		const severity = diagnostic.severity === 'error' ? 'Error' : 'Warning';
		return { file: path.resolve(cwd, diagnostic.filename), line, column, text: `line ${line}, col ${column}, ${severity} - ${diagnostic.message}${rule ? ` (${rule})` : ''}` };
	});
	lines.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
	return lines.map(line => `${line.file}: ${line.text}`).join('\n');
}

async function lint(args: string[], jsdoc = false): Promise<{ diagnostics: Diagnostic[]; number_of_files: number }> {
	const command = jsdoc ? ['run', '--bun', 'oxlint'] : ['lint', '--no-script'];
	const { stdout } = await run('bun', [...command, '--format', 'json', '--max-warnings', '0', '--no-error-on-unmatched-pattern', ...args], {
		cwd: root,
		env: jsdoc ? process.env : bunEnv,
		maxBuffer: 64 * 1024 * 1024
	}).catch(error => {
		if (error.code === 1 && error.stdout && JSON.parse(error.stdout).diagnostics?.length) {
			return error;
		}
		throw error;
	});
	return JSON.parse(stdout);
}

export async function oxlint(args: readonly string[]): Promise<number> {
	const started = Date.now();
	const { values, positionals } = parseArgs({
		args: [...args],
		options: { 'changed-since': { type: 'string' } },
		allowPositionals: true
	});
	const base = values['changed-since'];
	if (base !== undefined && positionals.length) {
		throw new Error('Pass either files to lint or --changed-since, not both.');
	}
	checkNoNewJavaScriptFiles(base);
	const scope = base !== undefined ? getChangedFilesScope(base, getLintScope) : undefined;
	const targets = scope?.kind === 'files' ? scope.files : positionals.length ? positionals : ['.'];
	if (!targets.length) {
		return 0;
	}
	// Expand explicit targets with the linter so folders, globs and ignores behave like a full run.
	const full = targets.includes('.');
	const files = new Set<string>();
	if (!full) {
		for (const batch of splitFiles(targets)) {
			const { stdout } = await run('bun', ['lint', '--no-script', '--list-files', '--no-error-on-unmatched-pattern', ...batch], {
				cwd: root, env: bunEnv, maxBuffer: 8 * 1024 * 1024
			});
			for (const file of stdout.split(/\r?\n/).filter(Boolean)) {
				files.add(path.relative(root, file).replaceAll('\\', '/'));
			}
		}
	}
	const typed = (file: string) => typeAwareLintFolders.some(folder => file.startsWith(folder));
	const ordinary = full ? [...typeAwareLintFolders.map(folder => `--ignore-pattern=${folder}**`), `--ignore-pattern=${api}`, '.'] : [...files].filter(file => !typed(file) && file !== api);
	const extensions = full ? typeAwareLintFolders : [...files].filter(typed);
	const jobs = [];
	if (full || files.has(api)) {
		jobs.push(lint([api], true));
	}
	const runGroup = async (files: readonly string[], flags: string[]) => {
		const results = [];
		for (const batch of splitFiles(files)) {
			results.push(await lint([...flags, ...batch]));
		}
		return results;
	};
	const results = (await Promise.all([...jobs, runGroup(ordinary, []), runGroup(extensions, ['--type-aware'])])).flat();
	const diagnostics = results.flatMap(result => result.diagnostics);
	if (diagnostics.length) {
		console.log(formatCompact(diagnostics, root));
	}
	const count = results.reduce((sum, result) => sum + result.number_of_files, 0);
	console.log(`Linted ${count} files in ${Date.now() - started}ms: ${diagnostics.length} problems.`);
	return diagnostics.length;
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

if (import.meta.main) {
	process.exitCode = await oxlint(process.argv.slice(2)) ? 1 : 0;
}
