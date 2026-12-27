/* SPDX-License-Identifier: MIT */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const { selectShard } = createRequire(import.meta.url)('../../test/unit/electron/testFiles.ts');

test('Electron shards cover each file once regardless of discovery order and separate slow files', () => {
	const files = ['slow', 'new', 'fast', 'slowest', 'empty', 'another'];
	const timings = { slow: 900, slowest: 1000, fast: 50, empty: 0 };
	for (const count of [1, 2, 4, 6]) {
		const shards = Array.from({ length: count }, (_, i) =>
			[...selectShard(i % 2 ? files.toReversed() : files, `${i + 1}/${count}`, timings)]);
		assert.deepEqual(shards.flat().sort(), files.toSorted());
		if (count > 1) {
			assert.ok(shards.every(shard => shard.length && !(shard.includes('slow') && shard.includes('slowest'))));
		}
	}
	assert.throws(() => selectShard(files, '3/2', timings));
	const shared = new Set(['slowest']);
	const shards = ['1/2', '2/2'].map(shard => [...selectShard(files, shard, timings, shared)]);
	assert.ok(shards.every(shard => shard.includes('slowest')));
	assert.deepEqual(shards.flat().sort(), [...files, 'slowest'].sort());
});

test('each lockfile invalidates only its own install while shared native build changes invalidate all', t => {
	const cwd = mkdtempSync(join(tmpdir(), 'ci-keys-'));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const git = (...args: string[]) => execFileSync('git', args, { cwd });
	git('init', '-q');
	mkdirSync(join(cwd, 'build/npm'), { recursive: true });
	mkdirSync(join(cwd, 'build/runtimes'));
	writeFileSync(join(cwd, 'package.json'), '{"packageManager":"bun@1.5.0"}');
	git('add', 'package.json');
	const keys = () => Object.fromEntries(execFileSync(process.execPath, [join(import.meta.dirname, 'installKey.ts')], { cwd, encoding: 'utf8' })
		.trim().split('\n').map(line => line.split('=')));
	const changed = (file: string, contents = 'changed') => {
		const before = keys();
		writeFileSync(join(cwd, file), contents);
		git('add', file);
		const after = keys();
		return Object.keys(before).filter(name => before[name] !== after[name]).sort();
	};
	assert.deepEqual(changed('bun.lock'), ['root']);
	assert.deepEqual(changed('build/bun.lock'), ['build']);
	assert.deepEqual(changed('build/runtimes/bun.lock'), ['runtimes']);
	const manifest = (scripts: Record<string, string>) => JSON.stringify({ packageManager: 'bun@1.5.0', scripts });
	assert.deepEqual(changed('package.json', manifest({ task: 'bun build/tasks.ts' })), []);
	const postinstall = 'node build/npm/postinstall.ts';
	assert.deepEqual(changed('package.json', manifest({ postinstall, hygiene: 'bun run task hygiene' })), ['root']);
	assert.deepEqual(changed('package.json', manifest({ postinstall, hygiene: 'node build/ci/hygiene.ts', 'core-ci': 'node build/ci/core.ts' })), []);
	assert.deepEqual(changed('package.json', manifest({ postinstall: 'bun run task' })), ['root']);
	assert.deepEqual(changed('package.json', manifest({ postinstall: 'bun run task', task: 'bun build/tasks.ts' })), ['root']);
	mkdirSync(join(cwd, '.github/actions/prepare-linux'), { recursive: true });
	assert.deepEqual(changed('.github/actions/prepare-linux/action.yml'), []);
	assert.deepEqual(changed('build/npm/update-localization-extension.ts'), []);
	assert.deepEqual(changed('build/npm/postinstall.ts'), ['build', 'root', 'runtimes']);
});
