/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync as hasOutput, mkdtempSync, readFileSync, rmSync, writeFileSync as writeRunner } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as runnerPath } from 'node:path';

type RunnerFacts = { specs: string[]; names: string[] };
export type RunnerInput = { runners: [path: string, source: string][] };

type Source = { file: string; source: string };

// Recognize only diagnostics that abort parsing. Duplicate bindings and
// missing const initializers can still have a complete declaration graph.
const fatalMessages = new Set([
	'Unexpected token',
	'Empty parenthesized expression',
	'Expected a semicolon or an implicit semicolon after a statement, but found none'
]);

function fatalFiles(output: Buffer, pending: Source[]) {
	const files = new Set<string>();
	let report: { diagnostics?: { filename: string; message: string; severity: string; code?: string }[] };
	try {
		report = JSON.parse(output.toString());
	} catch {
		return files;
	}
	const rest = new Set(pending.filter(item => item.source.includes('...')).map(item => item.file));
	for (const { filename, message, severity, code } of report.diagnostics ?? []) {
		// The two parsers disagree on recovery after malformed rest elements.
		if (rest.has(filename) && message.startsWith('Expected `')) {
			continue;
		}
		if (severity === 'error' && !code && (fatalMessages.has(message) || /^Expected `[^`]+`(?: or `[^`]+`)? but found `[^`]+`$/.test(message))) {
			files.add(filename);
		}
	}
	return files;
}

function scanFiles<T extends Source>(missing: T[], pluginSource: string, policy: string, accept: (item: T, json: string) => void, modules = false) {
	for (let start = 0; start < missing.length; start += 256) {
		const pending = missing.slice(start, start + 256);
		// Lint only the supplied Git blobs. Never resolve a repository plugin or config.
		let dir: string | undefined;
		try {
			dir = mkdtempSync(runnerPath(tmpdir(), 'ripple-'));
			const plugin = runnerPath(dir, 'capture.ts');
			writeRunner(plugin, pluginSource);
			if (modules) {
				writeRunner(runnerPath(dir, 'runnerPlugin.ts'), process.env.RIPPLE_PARSER!);
				writeRunner(runnerPath(dir, 'facts.ts'), process.env.RIPPLE_FACTS!);
			}
			writeRunner(
				runnerPath(dir, 'scan.json'),
				JSON.stringify({
					categories: { correctness: 'off' },
					jsPlugins: [{ name: 'ripple', specifier: plugin }],
					rules: { 'ripple/capture': 'warn' }
				})
			);
			for (const item of pending) {
				writeRunner(runnerPath(dir, item.file), item.source);
			}
			const result = Bun.spawnSync(
				[
					process.execPath,
					'--no-env-file',
					process.platform === 'win32' ? '--config=NUL' : '--config=/dev/null',
					'lint',
					'--no-script',
					'--no-inline-config',
					'--disable-nested-config',
					'--no-ignore',
					'--format=json',
					'-c',
					'scan.json',
					...pending.map(item => item.file)
				],
				{ cwd: dir, env: { ...process.env, RIPPLE_POLICY: policy }, stdout: 'pipe', stderr: 'ignore' }
			);
			if (result.exitCode === 0 || result.exitCode === 1) {
				const fatal = modules && result.exitCode === 1 ? fatalFiles(result.stdout, pending) : undefined;
				for (const item of pending) {
					const output = runnerPath(dir, item.file + '.json');
					if (hasOutput(output)) {
						accept(item, readFileSync(output, 'utf8'));
					} else if (fatal?.has(item.file)) {
						accept(item, `{"Fatal":${Bun.hash.xxHash3(Buffer.from(item.source))}}`);
					}
				}
			}
		} catch (error) {
			if (!['EDQUOT', 'ENOSPC', 'EACCES', 'EROFS', 'ENOENT', 'ENOTDIR'].includes(error.code)) {
				throw error;
			}
			break;
		} finally {
			if (dir) {
				rmSync(dir, { recursive: true, force: true });
			}
		}
	}
}

export function scanModules(modules: [source: string, tsx: boolean][], policy: string) {
	const results = modules.map(() => 'null');
	const files = modules.map(([source, tsx], index) => ({ file: index + (tsx ? '.tsx' : '.ts'), source, index }));
	scanFiles(files, process.env.RIPPLE_MODULES!, policy, (item, json) => (results[item.index] = json), true);
	return '[' + results.join(',') + ']';
}

export function runnerParser(aliases: string[], loaders: string[], pluginSource: string) {
	const policy = JSON.stringify({ aliases, loaders });
	const cache = new Map<string, RunnerFacts>();
	return ({ runners }: RunnerInput) => {
		const batch = runners.map(([path, source], i) => {
			const extension = /\.[cm]?[jt]sx?$/.exec(path)?.[0];
			const key = extension + ':' + Bun.CryptoHasher.hash('sha256', source, 'hex');
			return { source, key, file: extension ? i + extension : '', facts: cache.get(key) };
		});
		const missing = batch.filter(item => item.file && !item.facts);
		scanFiles(missing, pluginSource, policy, (item, json) => {
			const { specs, names }: RunnerFacts = JSON.parse(json);
			item.facts = { specs, names: names.map(name => String(Bun.hash.xxHash3(Buffer.from(name)) | 1n)) };
			cache.set(item.key, item.facts);
		});
		return batch.map(item => item.facts ?? null);
	};
}
