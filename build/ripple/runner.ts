/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync as hasOutput, mkdtempSync, readFileSync, rmSync, writeFileSync as writeRunner } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as runnerPath } from 'node:path';

type RunnerFacts = { specs: string[]; names: string[] };
export type RunnerInput = { runners: [path: string, source: string][] };

export function runnerParser(aliases: string[], loaders: string[], pluginSource: string) {
	const policy = JSON.stringify({ aliases, loaders });
	const cache = new Map<string, RunnerFacts>();
	return ({ runners }: RunnerInput) => {
		const batch = runners.map(([path, source], i) => {
			const extension = /\.[cm]?[jt]sx?$/.exec(path)?.[0];
			const key = extension + ':' + Bun.CryptoHasher.hash('sha256', source, 'hex');
			return { source, key, file: extension && i + extension, facts: cache.get(key) };
		});
		const missing = batch.filter(item => item.file && !item.facts);
		for (let start = 0; start < missing.length; start += 256) {
			const pending = missing.slice(start, start + 256);
			// Lint only the supplied Git blobs. Never resolve a repository plugin or config.
			let dir: string | undefined;
			try {
				dir = mkdtempSync(runnerPath(tmpdir(), 'ripple-'));
				const plugin = runnerPath(dir, 'capture.ts');
				writeRunner(plugin, pluginSource);
				writeRunner(
					runnerPath(dir, 'scan.json'),
					JSON.stringify({
						categories: { correctness: 'off' },
						jsPlugins: [{ name: 'ripple', specifier: plugin }],
						rules: { 'ripple/capture': 'warn' }
					})
				);
				for (const item of pending) {
					writeRunner(runnerPath(dir, item.file!), item.source);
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
						'-c',
						'scan.json',
						...pending.map(item => item.file!)
					],
					{
						cwd: dir,
						env: { ...process.env, RIPPLE_POLICY: policy },
						stdout: 'ignore',
						stderr: 'ignore'
					}
				);
				if (result.exitCode === 0 || result.exitCode === 1) {
					for (const item of pending) {
						const output = runnerPath(dir, item.file + '.json');
						// Bun skips some recoverable parse errors. Leave those to the legacy parser.
						if (hasOutput(output)) {
							const { specs, names }: RunnerFacts = JSON.parse(readFileSync(output, 'utf8'));
							item.facts = { specs, names: names.map(name => String(Bun.hash.xxHash3(Buffer.from(name)) | 1n)) };
							cache.set(item.key, item.facts);
						}
					}
				}
			} catch (error) {
				if (!['EDQUOT', 'ENOSPC', 'EACCES', 'EROFS', 'ENOENT'].includes(error.code)) {
					throw error;
				}
				break;
			} finally {
				if (dir) {
					rmSync(dir, { recursive: true, force: true });
				}
			}
		}
		return batch.map(item => item.facts ?? null);
	};
}
