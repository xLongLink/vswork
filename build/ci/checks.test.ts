/* SPDX-License-Identifier: MIT */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { packageImpact } from '../ripple/packageImpact.ts';
import { fullSuiteReason } from '../ripple/plan.ts';
import { selectSuites } from './suites.ts';

const { selectShard } = createRequire(import.meta.url)('../../test/unit/electron/testFiles.ts');

test('package changes distinguish runtime readers, direct dependency changes and install permissions', () => {
	const config = { ignoredFields: ['distro'] };
	const before = { dependencies: { removed: '1', stable: '2' }, overrides: { parent: { x: '1', y: '2' } } };
	const metadata = { ...before, description: 'new', distro: true, scripts: { lint: 'bun lint' }, overrides: { parent: { y: '2', x: '1' } } };
	const ignored = packageImpact(config, before, metadata);
	assert.equal(ignored.packageJson, false);
	assert.deepEqual(ignored.packages, []);
	const changed = packageImpact(config, before, {
		...metadata,
		dependencies: { stable: '2' },
		peerDependencies: { added: '1' },
		allowScripts: { '@scope/native@2': true }
	});
	assert.equal(changed.packageJson, true);
	assert.deepEqual(changed.packages, ['removed', 'added']);
	assert.deepEqual(changed.installed, ['@scope/native']);
});

test('Bun selects the full suite for lifecycle hooks and packages loaded through runner scripts', () => {
	const config = {
		modules: ['src/**/*.ts'],
		runEverything: { runner: ['test/main.ts'] },
		runEveryIntegrationTest: {},
		pathAliases: { 'vs/': 'src/vs/' },
		packages: { testScripts: ['install', 'test-node'], toolchain: ['compiler'] }
	};
	const full = (manifest: object) => {
		const files = new Map([
			['package.json', JSON.stringify(manifest)],
			['test/main.ts', `import './helper.js';`],
			['test/helper.ts', `import '@scope/runtime/sub'; import type { T } from 'types'; import 'vs/foo';`]
		]);
		return fullSuiteReason(config, new Set(['package.json']), new Set(files.keys()), file => files.get(file)!, {});
	};
	assert.ok(full({ scripts: { postinstall: 'new' } }));
	assert.ok(full({ scripts: { 'pretest-node': 'new' } }));
	assert.ok(full({ devDependencies: { compiler: '2' } }));
	assert.ok(full({ optionalDependencies: { '@scope/runtime': '2' } }));
	assert.equal(full({ scripts: { 'prepretest-node': 'new' }, dependencies: { types: '2', vs: '2', '@scope/other': '2' } }), undefined);
});

test('full-suite checks follow runner dependencies without treating type-only or excluded scripts as runtime inputs', () => {
	const config = {
		modules: ['src/**/*.ts'],
		runEverything: { runner: ['test/**', '!test/fixtures/**'] },
		runEveryIntegrationTest: { integration: ['integration.ts'] }
	};
	const files = new Map([
		['test/main.ts', `import '../tools/entry.js'; import type { T } from '../tools/types.js';`],
		['tools/entry.ts', `export * from './lib.mjs'; import '../test/fixtures/mock.ts';`],
		['tools/lib.mts', `import './entry.js';`],
		['tools/types.ts', 'export interface T {}'],
		['test/fixtures/mock.ts', ''],
		['integration.ts', ''],
		['src/main.ts', 'export const value = 1;']
	]);
	const full = (file: string) => fullSuiteReason(config, new Set([file]), new Set(files.keys()), name => files.get(name)!);
	assert.ok(full('test/deleted.ts'));
	assert.ok(full('tools/lib.mts'));
	assert.equal(full('tools/types.ts'), undefined);
	assert.equal(full('test/fixtures/mock.ts'), undefined);
	assert.equal(full('integration.ts'), undefined);
	files.set('src/main.ts', 'export const value = ');
	assert.ok(full('tools/types.ts'));
});

test('suite selection distinguishes empty integration lists from full runs and shards after mandatory tests are added', () => {
	const scope = { build: 'false', extensions: 'true', extensionSuites: 'git' };
	const unit = Array.from({ length: 295 }, (_, i) => `src/test/${i}.test.ts`);
	const plan = { select: true, unit, integration: { select: true, files: [] } };
	const selected = selectSuites(scope, plan);
	assert.equal(selected.unit?.length, 300);
	assert.ok(selected.suites.includes('electron-2-2'));
	assert.ok(!selected.suites.includes('integration'));
	assert.ok(selected.suites.includes('extensions'));
	assert.equal(selected.extensions, false);
	plan.integration.select = false;
	assert.ok(selectSuites(scope, plan).suites.includes('integration'));
	const full = selectSuites(scope);
	assert.ok(full.suites.includes('electron-6-6'));
	assert.ok(full.suites.includes('integration'));
	assert.ok(full.extensions);
	assert.equal(full.unit, undefined);
});

test('Electron shards cover each file once regardless of discovery order and separate slow files', () => {
	const files = ['slow', 'new', 'fast', 'slowest', 'empty', 'another'];
	const timings = { slow: 900, slowest: 1000, fast: 50, empty: 0 };
	for (const count of [1, 2, 4, 6]) {
		const shards = Array.from({ length: count }, (_, i) => [...selectShard(i % 2 ? files.toReversed() : files, `${i + 1}/${count}`, timings)]);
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
	const keys = () =>
		Object.fromEntries(
			execFileSync(process.execPath, [join(import.meta.dirname, 'installKey.ts')], { cwd, encoding: 'utf8' })
				.trim()
				.split('\n')
				.map(line => line.split('='))
		);
	const changed = (file: string, contents = 'changed') => {
		const before = keys();
		writeFileSync(join(cwd, file), contents);
		git('add', file);
		const after = keys();
		return Object.keys(before)
			.filter(name => before[name] !== after[name])
			.sort();
	};
	assert.deepEqual(changed('bun.lock'), ['root']);
	assert.deepEqual(changed('build/bun.lock'), ['build']);
	assert.deepEqual(changed('build/runtimes/bun.lock'), ['runtimes']);
	const manifest = (scripts: Record<string, string>) => JSON.stringify({ packageManager: 'bun@1.5.0', scripts });
	assert.deepEqual(changed('package.json', manifest({ task: 'bun build/tasks.ts' })), []);
	const postinstall = 'bun build/npm/postinstall.ts';
	assert.deepEqual(changed('package.json', manifest({ postinstall, hygiene: 'bun run task hygiene' })), ['root']);
	assert.deepEqual(changed('package.json', manifest({ postinstall, hygiene: 'node build/ci/hygiene.ts', 'core-ci': 'node build/ci/core.ts' })), []);
	assert.deepEqual(changed('package.json', manifest({ postinstall: 'bun run task' })), ['root']);
	assert.deepEqual(changed('package.json', manifest({ postinstall: 'bun run task', task: 'bun build/tasks.ts' })), ['root']);
	mkdirSync(join(cwd, '.github/actions/prepare-linux'), { recursive: true });
	assert.deepEqual(changed('.github/actions/prepare-linux/action.yml'), []);
	assert.deepEqual(changed('build/npm/update-localization-extension.ts'), []);
	assert.deepEqual(changed('build/npm/postinstall.ts'), ['build', 'root', 'runtimes']);
});
