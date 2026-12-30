/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import { suite, test } from 'node:test';
import * as os from 'os';
import * as path from 'path';

import {
    type BuildFastChanges,
    type BuildFastSnapshot,
    type BuildFastState,
    collectSnapshot,
    computeChangedPaths,
    createBuildFastState,
    createBuildPlan,
    type OutputStatus,
    parseNullSeparatedPaths,
    type StateReadResult
} from '../../../build/incremental.ts';
import { runBuildFast } from '../../../build/index.ts';
import { createBuildFastPrerequisites } from '../../../build/prepareClient.ts';
import { assembleBundle, buildComponents } from '../../../web/core/build/components.ts';
import { applyIncrementalClientChanges, getOutputRelativePath } from '../../../web/core/build/transpile.ts';

const environment = 'test-environment';
const outputsPresent: OutputStatus = { client: true, extensions: true };

test('workspace builds isolate dependencies and keep assembled modules in sync', async (t) => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vswork-components-'));
    t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
    await write(root, 'web/core/package.json', '{"dependencies":{}}');
    await write(root, 'web/editor/package.json', '{"dependencies":{"@vswork/core":"workspace:*"}}');
    const source = 'web/core/src/common/value.ts';
    await write(root, source, 'export const value = 1;');
    await write(root, 'web/editor/src/mainView.ts', `export { value } from '@vswork/core/common/value.js';`);
    await write(root, 'web/core/tests/common/helper.ts', `export { value } from '../../src/common/value.js';`);
    await write(
        root,
        'web/editor/tests/view/browser/view.test.ts',
        `export { value } from '@vswork/core/tests/common/helper.js';`
    );
    await write(root, 'web/web/dist/keep', '');
    const rustOutput = 'web/artcraft/target/debug/editor';
    await write(root, rustOutput, 'native binary');
    await applyIncrementalClientChanges(root, '.build/out', [rustOutput]);
    await buildComponents(['editor'], { repoRoot: root });
    assert.ok(!fs.existsSync(path.join(root, '.build/out')));
    assert.ok(fs.existsSync(path.join(root, 'web/web/dist/keep')));
    assert.ok(!fs.existsSync(path.join(root, 'web/editor/dist/vs/editor/view/test/browser/view.test.js')));
    const dist = path.join(root, 'web/core/dist/vs/base/common/value.js');
    const assembled = path.join(root, '.build/out/vs/base/common/value.js');
    assert.ok(fs.existsSync(dist));
    const linked = path.join(root, 'web/editor/dist/vs/editor/mainView.ts');
    await fs.promises.utimes(linked, 1, 1);
    await using bundle = await assembleBundle('editor', root);
    const entry = path.join(bundle.path, 'vs/editor/mainView.ts');
    assert.equal(fs.statSync(linked).mtimeMs, 1000);
    assert.equal(await Bun.file(entry).text(), await Bun.file(linked).text());
    assert.match(await Bun.file(entry).text(), /\.\.\/base\/common\/value\.js/);
    assert.ok(!fs.existsSync(path.join(bundle.path, 'vs/editor/mainView.js')));
    await write(root, 'web/editor/src/mainView.ts', 'export const latest = 2;');
    await using next = await assembleBundle('editor', root);
    assert.match(await Bun.file(path.join(next.path, 'vs/editor/mainView.ts')).text(), /latest = 2/);
    assert.doesNotMatch(await Bun.file(entry).text(), /latest = 2/);
    await write(root, 'web/editor/src/mainView.ts', `export { value } from '@vswork/core/common/value.js';`);
    await fs.promises.utimes(dist, 1, 1);
    await buildComponents(['editor'], { outDir: '.build/out', tests: true, repoRoot: root });
    for (const file of ['view/test/browser/view.test.js', 'mainView.js']) {
        const entry = (await import(path.join(root, '.build/out/vs/editor', file))) as Record<string, unknown>;
        assert.equal(entry.value, 1);
    }
    assert.equal(fs.statSync(dist).mtimeMs, 1000);
    const helper = path.join(root, '.build/out/vs/base/test/common/helper.js');
    const prepare = () => buildComponents(['editor'], { outDir: '.build/out', tests: true, repoRoot: root });
    await fs.promises.utimes(helper, 1, 1);
    await prepare();
    assert.equal(fs.statSync(helper).mtimeMs, 1000);
    await fs.promises.writeFile(assembled, 'stale');
    await prepare();
    assert.equal(await Bun.file(assembled).text(), await Bun.file(dist).text());
    await fs.promises.writeFile(dist, 'stale');
    await prepare();
    assert.match(await Bun.file(dist).text(), /value = 1/);
    await write(root, 'web/core/tests/common/helper.ts', 'export const value = 42;');
    await prepare();
    assert.match(await Bun.file(helper).text(), /value = 42/);
    await fs.promises.unlink(helper);
    await prepare();
    assert.match(await Bun.file(helper).text(), /value = 42/);
    await fs.promises.unlink(dist);
    await buildComponents(['editor'], { repoRoot: root });
    assert.equal(await Bun.file(dist).text(), await Bun.file(assembled).text());
    await write(root, source, 'export const value = 3;');
    await buildComponents(['editor'], { repoRoot: root });
    assert.match(await Bun.file(dist).text(), /value = 3/);
    await write(root, source, 'export const value = 2;');
    await applyIncrementalClientChanges(root, '.build/out', [source]);
    const linkedValue = path.join(root, 'web/core/dist/vs/base/common/value.ts');
    assert.match(await Bun.file(linkedValue).text(), /value = 2/);
    assert.equal((await loadOutput(root, 'vs/base/common/value')).module.value, 2);
    assert.equal(await Bun.file(dist).text(), await Bun.file(assembled).text());
    await fs.promises.unlink(path.join(root, source));
    await applyIncrementalClientChanges(root, '.build/out', [source]);
    assert.ok(!fs.existsSync(dist) && !fs.existsSync(assembled));
    assert.ok(!fs.existsSync(linkedValue));
});

suite('build-fast planning', () => {
    test('parses NUL-separated Git paths', () => {
        assert.deepStrictEqual(parseNullSeparatedPaths(Buffer.from('src/one.ts\0web/extensions/two file.ts\0')), [
            'src/one.ts',
            'web/extensions/two file.ts'
        ]);
    });

    test('detects dirty edits, reverts, and committed changes', () => {
        const saved: BuildFastSnapshot = {
            head: 'saved',
            dirty: {
                'src/already-built.ts': 'same',
                'src/edited-again.ts': 'old',
                'src/reverted.ts': 'dirty',
                'src/deleted.ts': null
            }
        };
        const current: BuildFastSnapshot = {
            head: 'current',
            dirty: {
                'src/already-built.ts': 'same',
                'src/edited-again.ts': 'new',
                'src/deleted.ts': null,
                'src/untracked.ts': 'untracked'
            }
        };

        assert.deepStrictEqual(computeChangedPaths(saved, current, ['src/committed.ts']), [
            'src/committed.ts',
            'src/edited-again.ts',
            'src/reverted.ts',
            'src/untracked.ts'
        ]);
    });

    test('creates a clean no-op plan', () => {
        assert.deepStrictEqual(createBuildPlan(savedState(), environment, changes(), outputsPresent, false), {
            reason: 'inputs and outputs are up to date',
            changedPaths: [],
            client: 'skip',
            extensions: 'skip'
        });
    });

    test('routes client and extension changes independently', () => {
        assert.equal(
            createBuildPlan(
                savedState(),
                environment,
                changes(['web/extensions/git/src/git.ts', 'web/extensions/build/compile.mts']),
                outputsPresent,
                false
            ).extensions,
            'full'
        );
        assert.deepStrictEqual(
            createBuildPlan(
                savedState(),
                environment,
                changes([
                    'web/extensions/configuration-editing/src/configurationEditingMain.ts',
                    'web/core/src/main.ts'
                ]),
                outputsPresent,
                false
            ),
            {
                reason: '2 input path(s) changed',
                changedPaths: [
                    'web/core/src/main.ts',
                    'web/extensions/configuration-editing/src/configurationEditingMain.ts'
                ],
                client: 'incremental',
                extensions: 'incremental',
                selectedExtensions: ['configuration-editing']
            }
        );
    });

    test('falls back fully for missing state and build inputs', () => {
        assert.deepStrictEqual(
            [
                createBuildPlan(
                    { state: undefined, reason: 'incremental state is missing' },
                    environment,
                    changes(),
                    outputsPresent,
                    false
                ),
                createBuildPlan(
                    savedState(),
                    environment,
                    changes(['web/core/build/components.ts']),
                    outputsPresent,
                    false
                ),
                createBuildPlan(savedState(), environment, changes(['build/index.ts']), outputsPresent, false)
            ],
            [
                { reason: 'incremental state is missing', changedPaths: [], client: 'full', extensions: 'full' },
                {
                    reason: 'build configuration or dependencies changed',
                    changedPaths: ['web/core/build/components.ts'],
                    client: 'full',
                    extensions: 'full'
                },
                {
                    reason: 'build configuration or dependencies changed',
                    changedPaths: ['build/index.ts'],
                    client: 'full',
                    extensions: 'full'
                }
            ]
        );
    });

    test('rebuilds only the lane with a missing output', () => {
        assert.deepStrictEqual(
            createBuildPlan(savedState(), environment, changes(), { client: false, extensions: true }, false),
            { reason: 'client output is missing', changedPaths: [], client: 'full', extensions: 'skip' }
        );
    });

    test('cold and forced client-only builds never select extension lanes', () => {
        assert.deepStrictEqual(
            [
                createBuildPlan(
                    { state: undefined, reason: 'incremental state is missing' },
                    environment,
                    changes(),
                    outputsPresent,
                    false,
                    true
                ),
                createBuildPlan(
                    savedState(),
                    environment,
                    changes(['web/core/build/components.ts']),
                    outputsPresent,
                    false,
                    true
                ),
                createBuildPlan(savedState(), environment, changes(), outputsPresent, true, true)
            ].map((plan) => [plan.client, plan.extensions]),
            [
                ['full', 'skip'],
                ['full', 'skip'],
                ['full', 'skip']
            ]
        );
    });

    test('client-only updates preserve pending extension and dependency changes', () => {
        const previous = state({ 'web/extensions/git/src/git.ts': 'old' });
        const snapshot: BuildFastSnapshot = { head: 'next', dirty: { 'web/extensions/git/src/git.ts': 'new' } };
        const updated = createBuildFastState(previous, environment, snapshot, true);
        const pendingChanges = computeChangedPaths(updated.extensions, snapshot, ['bun.lock']);
        const plan = createBuildPlan(
            { state: updated, reason: undefined },
            environment,
            { client: [], extensions: pendingChanges },
            outputsPresent,
            false
        );
        assert.deepStrictEqual(
            { snapshots: [updated.client, updated.extensions], modes: [plan.client, plan.extensions] },
            { snapshots: [snapshot, previous.extensions], modes: ['skip', 'full'] }
        );
    });

    test('client-only initialization does not trust pre-existing non-client outputs', () => {
        const snapshot: BuildFastSnapshot = { head: 'saved', dirty: {} };
        const updated = createBuildFastState(undefined, environment, snapshot, true);
        const plan = createBuildPlan(
            { state: updated, reason: undefined },
            environment,
            changes(),
            outputsPresent,
            false
        );
        assert.deepStrictEqual([plan.client, plan.extensions], ['skip', 'full']);
    });

    test('incompatible state is not retained for unselected lanes', () => {
        const snapshot: BuildFastSnapshot = { head: 'next', dirty: {} };
        for (const change of [{ environment: 'old' }, { recipe: 1 }, { schema: 1 }]) {
            const updated = createBuildFastState({ ...state(), ...change }, environment, snapshot, true);
            assert.deepStrictEqual(updated.client, snapshot);
            assert.strictEqual(updated.extensions, undefined);
        }
    });

    test('client-only no-op ignores missing extension outputs and extension edits', () => {
        const plan = createBuildPlan(
            savedState(),
            environment,
            changes(['web/extensions/git/src/git.ts']),
            { client: true, extensions: false },
            false,
            true
        );
        assert.deepStrictEqual(plan, {
            reason: 'inputs and outputs are up to date',
            changedPaths: [],
            client: 'skip',
            extensions: 'skip'
        });
    });

    test('regenerates changed or deleted generated metadata', () => {
        const proposals = 'web/platform/src/extensions/common/extensionsApiProposals.ts';
        const points = 'web/workbench/src/services/extensions/common/extensionPoints.json';
        for (const [input, output, task] of [
            ['web/workbench/src/api/vscode-dts/vscode.proposed.example.d.ts', proposals, 'compile-api-proposal-names'],
            [proposals, proposals, 'compile-api-proposal-names'],
            [points, points, 'compile-extension-point-names']
        ]) {
            const plan = createBuildFastPrerequisites(false, [input]);
            assert.deepEqual(plan.tasks, [task]);
            assert.deepEqual(plan.generatedFiles, [output]);
            assert.ok(plan.clientChangedPaths.includes(output));
        }
    });
});

suite('build-fast orchestration', () => {
    test('keeps lane state correct across client-only, default, edits, commits and failures', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-run-'));
        try {
            runGit(repoRoot, ['init']);
            runGit(repoRoot, ['config', 'user.email', 'build-fast@example.com']);
            runGit(repoRoot, ['config', 'user.name', 'Build Fast Test']);
            await write(repoRoot, '.gitignore', '.build/\nout/\n**/out/\n**/dist/\n');
            await write(repoRoot, 'package.json', JSON.stringify({ type: 'module' }));
            await write(repoRoot, 'web/core/src/main.ts', 'export const value: number = 1;\n');
            await write(repoRoot, 'web/core/src/data.json', '{"value":1}');
            await write(repoRoot, 'web/extensions/git/src/git.ts', 'export const version = 1;');
            await write(
                repoRoot,
                'build-task.ts',
                `
					import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
					import { dirname } from 'node:path';
					const root = import.meta.dirname;
					const args = process.argv.slice(2);
					appendFileSync(root + '/.build/tasks', args.join(' ') + '\\n');
					if (existsSync(root + '/.build/fail')) { throw new Error('fixture failure'); }
					if (existsSync(root + '/.build/prerequisite-late')) {
						writeFileSync(root + '/web/core/src/late.ts', 'export const late = true;');
					}
					if (args.includes('compile')) { throw new Error('unexpected type check'); }
					const output = args.includes('transpile')
						? '/web/extensions/configuration-editing/out/configurationEditingMain.js'
						: undefined;
					if (output) {
						mkdirSync(dirname(root + output), { recursive: true });
						writeFileSync(root + output, 'built');
					}
				`
            );
            await write(repoRoot, 'build/prepareClient.ts', `import '../build-task.ts';`);
            await write(repoRoot, 'web/extensions/build/compile.mts', `import '../../../build-task.ts';`);
            await write(
                repoRoot,
                'web/core/build/components.ts',
                `
					import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
					const root = new URL('../../../', import.meta.url);
					appendFileSync(new URL('.build/tasks', root), 'client\\n');
					if (existsSync(new URL('.build/fail', root))) { throw new Error('fixture failure'); }
					mkdirSync(new URL('.build/out/vs/base', root), { recursive: true });
					writeFileSync(new URL('.build/out/main.js', root), readFileSync(new URL('web/core/src/main.ts', root)));
					if (existsSync(new URL('web/core/src/data.json', root))) {
						writeFileSync(new URL('.build/out/vs/base/data.json', root), readFileSync(new URL('web/core/src/data.json', root)));
					}
					if (existsSync(new URL('.build/late', root))) {
						writeFileSync(new URL('web/core/src/main.ts', root), 'export const value: number = 3;\\n');
					}
				`
            );
            runGit(repoRoot, ['add', '.']);
            runGit(repoRoot, ['commit', '-m', 'initial']);
            const tasksFile = path.join(repoRoot, '.build/tasks');
            const stateFile = path.join(repoRoot, '.build/build-fast/state.json');
            const results: object[] = [];
            const capture = async () => {
                const saved = JSON.parse(await fs.promises.readFile(stateFile, 'utf8')) as BuildFastState;
                results.push({
                    tasks: (await fs.promises.readFile(tasksFile, 'utf8')).trim().split('\n').sort(),
                    lanes: [!!saved.client, !!saved.extensions]
                });
                await fs.promises.writeFile(tasksFile, '');
            };

            await runBuildFast(repoRoot, false, true);
            await capture();
            await runBuildFast(repoRoot, false, true);
            await capture();
            await write(repoRoot, 'web/core/src/main.ts', 'export const value: number = 2;\n');
            await fs.promises.rm(path.join(repoRoot, 'web/core/src/data.json'));
            await runBuildFast(repoRoot, false, true);
            assert.deepStrictEqual(
                {
                    value: (await loadOutput(repoRoot, 'main')).module.value,
                    deleted: fs.existsSync(path.join(repoRoot, '.build/out/vs/base/data.json'))
                },
                { value: 2, deleted: false }
            );
            await capture();
            await runBuildFast(repoRoot, false);
            await capture();

            await write(repoRoot, 'web/extensions/git/src/git.ts', 'export const version = 2;');
            runGit(repoRoot, ['add', '.']);
            runGit(repoRoot, ['commit', '-m', 'edit extension']);
            await runBuildFast(repoRoot, false, true);
            await capture();
            await runBuildFast(repoRoot, false);
            await capture();
            await runBuildFast(repoRoot, false);
            await capture();

            await fs.promises.rm(path.join(repoRoot, '.build/out'), { recursive: true });
            await runBuildFast(repoRoot, false, true);
            await capture();
            await runBuildFast(repoRoot, true, true);
            await capture();
            await write(repoRoot, '.build/fail', '');
            await assert.rejects(runBuildFast(repoRoot, true, true), /prerequisites build failed/);
            assert.strictEqual(fs.existsSync(stateFile), false);
            await fs.promises.rm(path.join(repoRoot, '.build/fail'));
            await fs.promises.writeFile(tasksFile, '');
            await runBuildFast(repoRoot, false, true);
            await capture();

            await write(repoRoot, '.build/late', '');
            await runBuildFast(repoRoot, true, true);
            await capture();
            await fs.promises.rm(path.join(repoRoot, '.build/late'));
            await runBuildFast(repoRoot, false, true);
            await capture();
            assert.strictEqual((await loadOutput(repoRoot, 'main')).module.value, 3);

            await write(repoRoot, '.build/prerequisite-late', '');
            await write(repoRoot, 'web/workbench/src/api/vscode-dts/vscode.proposed.example.d.ts', 'export {};');
            await runBuildFast(repoRoot, false, true);
            await capture();
            assert.strictEqual(fs.existsSync(path.join(repoRoot, '.build/out/late.js')), false);
            await fs.promises.rm(path.join(repoRoot, '.build/prerequisite-late'));
            await runBuildFast(repoRoot, false, true);
            await capture();
            assert.strictEqual((await loadOutput(repoRoot, 'vs/base/late')).module.late, true);

            const clientTasks = ['client', 'copy-codicons compile-api-proposal-names compile-extension-point-names'];
            assert.deepStrictEqual(results, [
                { tasks: clientTasks, lanes: [true, false] },
                { tasks: [''], lanes: [true, false] },
                { tasks: [''], lanes: [true, false] },
                { tasks: ['transpile'], lanes: [true, true] },
                { tasks: [''], lanes: [true, true] },
                { tasks: ['transpile --extensions git'], lanes: [true, true] },
                { tasks: [''], lanes: [true, true] },
                { tasks: clientTasks, lanes: [true, true] },
                { tasks: clientTasks, lanes: [true, true] },
                { tasks: clientTasks, lanes: [true, false] },
                { tasks: clientTasks, lanes: [true, false] },
                { tasks: [''], lanes: [true, false] },
                { tasks: ['compile-api-proposal-names'], lanes: [true, false] },
                { tasks: [''], lanes: [true, false] }
            ]);

            const lock = path.join(repoRoot, '.build/build-fast/lock');
            await fs.promises.writeFile(lock, String(process.pid));
            await assert.rejects(runBuildFast(repoRoot, true), /already running/);
            assert.equal(await fs.promises.readFile(lock, 'utf8'), String(process.pid));
            await fs.promises.unlink(lock);

            await fs.promises.rm(path.join(repoRoot, '.git'), { recursive: true });
            await write(repoRoot, 'web/core/src/main.ts', 'export const value = 4;');
            await runBuildFast(repoRoot, false, true);
            assert.equal((await loadOutput(repoRoot, 'main')).module.value, 4);
            assert.equal(fs.existsSync(stateFile), false);
            assert.ok(!fs.readFileSync(tasksFile, 'utf8').includes('transpile'));
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });
});

suite('build-fast Git discovery', () => {
    test('snapshots a tracked file replaced by a directory', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-git-'));
        try {
            runGit(repoRoot, ['init']);
            runGit(repoRoot, ['config', 'user.email', 'build-fast@example.com']);
            runGit(repoRoot, ['config', 'user.name', 'Build Fast Test']);
            await write(repoRoot, 'web/core/src/entry', 'file');
            runGit(repoRoot, ['add', 'web/core/src/entry']);
            runGit(repoRoot, ['commit', '-m', 'initial']);

            await fs.promises.rm(path.join(repoRoot, 'web/core/src/entry'));
            await write(repoRoot, 'web/core/src/entry/child.txt', 'child');

            const snapshot = await collectSnapshot(repoRoot);
            assert.deepStrictEqual(snapshot.dirty, {
                'web/core/src/entry': null,
                'web/core/src/entry/child.txt': createHash('sha256').update('child').digest('hex')
            });
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });
});

suite('incremental client output', () => {
    test('runs decorated modules without runtime imports and preserves class field initialization', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-'));
        try {
            await write(
                repoRoot,
                'web/core/src/service.ts',
                `
				let parameter = -1;
				function inject(_target: unknown, _key: unknown, index: number) { parameter = index; }
				class Service { constructor(@inject readonly id: number) {} }
				export const value = new Service(42).id + parameter;
			`
            );
            await write(
                repoRoot,
                'web/core/src/client.ts',
                `
				class Client {
					readonly value = this.id;
					constructor(readonly id: number) {}
				}
				export const value = new Client(42).value;
				export const worker = './worker.ts?esm';
			`
            );
            await applyIncrementalClientChanges(repoRoot, '.build/out', [
                'web/core/src/service.ts',
                'web/core/src/client.ts'
            ]);
            for (const name of ['service', 'client']) {
                const { code, module } = await loadOutput(repoRoot, `vs/base/${name}`);
                assert.strictEqual(module.value, 42);
                if (name === 'client') {
                    assert.strictEqual(module.worker, './worker.js?esm');
                }
                const map = JSON.parse(
                    Buffer.from(code.split('sourceMappingURL=data:application/json;base64,')[1], 'base64').toString()
                ) as { mappings: string; sourcesContent?: string[] };
                assert.ok(map.mappings.length);
                assert.strictEqual(map.sourcesContent, undefined);
            }
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });

    test('transpiles TypeScript, copies resources and declarations, and removes deleted outputs', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-'));
        try {
            await write(repoRoot, 'web/core/src/sample.ts', 'export const value: number = 1;\n');
            const api = 'web/workbench/src/api/vscode-dts/vscode.d.ts';
            await write(repoRoot, api, 'export declare const value: number;\n');
            await write(repoRoot, 'web/core/src/data.json', '{"value":1}\n');

            await applyIncrementalClientChanges(repoRoot, '.build/out', [
                'web/core/src/sample.ts',
                api,
                'web/core/src/data.json'
            ]);

            const initial = {
                js: await loadOutput(repoRoot, 'vs/base/sample'),
                declaration: await fs.promises.readFile(
                    path.join(repoRoot, '.build/out/vscode-dts/vscode.d.ts'),
                    'utf8'
                ),
                resource: await fs.promises.readFile(path.join(repoRoot, '.build/out/vs/base/data.json'), 'utf8')
            };
            assert.deepStrictEqual(
                {
                    jsContainsType: initial.js.code.includes(': number'),
                    value: initial.js.module.value,
                    declaration: initial.declaration,
                    resource: initial.resource
                },
                {
                    jsContainsType: false,
                    value: 1,
                    declaration: 'export declare const value: number;\n',
                    resource: '{"value":1}\n'
                }
            );

            await fs.promises.rm(path.join(repoRoot, 'web/core/src/sample.ts'));
            await applyIncrementalClientChanges(repoRoot, '.build/out', ['web/core/src/sample.ts']);
            assert.strictEqual(fs.existsSync(path.join(repoRoot, '.build/out/vs/base/sample.js')), false);
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });

    test('preserves BOM behavior and resolves output collisions like a full build', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-'));
        try {
            await write(repoRoot, 'web/core/src/vs/test/fixtures/utf8/resource.txt', 'hello');
            await write(repoRoot, 'web/core/src/collision.ts', 'export const source: string = "ts";\n');
            await write(repoRoot, 'web/core/src/collision.js', 'export const source = "js";\n');

            await applyIncrementalClientChanges(repoRoot, '.build/out', [
                'web/core/src/vs/test/fixtures/utf8/resource.txt',
                'web/core/src/collision.ts'
            ]);

            assert.deepStrictEqual(
                {
                    bom: [
                        ...(
                            await fs.promises.readFile(
                                path.join(repoRoot, '.build/out/vs/base/vs/test/fixtures/utf8/resource.txt')
                            )
                        ).subarray(0, 3)
                    ],
                    collision: await fs.promises.readFile(
                        path.join(repoRoot, '.build/out/vs/base/collision.js'),
                        'utf8'
                    ),
                    declarationOutput: getOutputRelativePath('sample.d.ts'),
                    typeScriptOutput: getOutputRelativePath('sample.ts')
                },
                {
                    bom: [0xef, 0xbb, 0xbf],
                    collision: 'export const source = "js";\n',
                    declarationOutput: 'sample.d.ts',
                    typeScriptOutput: 'sample.js'
                }
            );
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });

    test('handles file and directory transitions without racing writes', async () => {
        const repoRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'vscode-build-fast-'));
        try {
            await write(repoRoot, 'web/core/src/tree', 'file');
            await applyIncrementalClientChanges(repoRoot, '.build/out', ['web/core/src/tree']);

            await fs.promises.rm(path.join(repoRoot, 'web/core/src/tree'));
            await write(repoRoot, 'web/core/src/tree/child.txt', 'child');
            await applyIncrementalClientChanges(repoRoot, '.build/out', [
                'web/core/src/tree',
                'web/core/src/tree/child.txt'
            ]);
            const directoryOutput = await fs.promises.readFile(
                path.join(repoRoot, '.build/out/vs/base/tree/child.txt'),
                'utf8'
            );

            await fs.promises.rm(path.join(repoRoot, 'web/core/src/tree'), { recursive: true });
            await write(repoRoot, 'web/core/src/tree', 'file-again');
            await applyIncrementalClientChanges(repoRoot, '.build/out', [
                'web/core/src/tree/child.txt',
                'web/core/src/tree'
            ]);

            assert.deepStrictEqual(
                {
                    directoryOutput,
                    fileOutput: await fs.promises.readFile(path.join(repoRoot, '.build/out/vs/base/tree'), 'utf8')
                },
                { directoryOutput: 'child', fileOutput: 'file-again' }
            );
        } finally {
            await fs.promises.rm(repoRoot, { recursive: true, force: true });
        }
    });
});

function state(dirty: Readonly<Record<string, string | null>> = {}): BuildFastState {
    const snapshot: BuildFastSnapshot = { head: 'saved', dirty };
    return createBuildFastState(undefined, environment, snapshot, false);
}

function changes(paths: readonly string[] = []): BuildFastChanges {
    return { client: paths, extensions: paths };
}

function savedState(): StateReadResult {
    return { state: state(), reason: undefined };
}

async function loadOutput(repoRoot: string, name: string) {
    const code = await fs.promises.readFile(path.join(repoRoot, `.build/out/${name}.js`), 'utf8');
    return {
        code,
        module: (await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as Record<
            string,
            unknown
        >
    };
}

async function write(repoRoot: string, relativePath: string, contents: string): Promise<void> {
    const filePath = path.join(repoRoot, relativePath);
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await fs.promises.writeFile(filePath, contents);
}

function runGit(repoRoot: string, args: readonly string[]): void {
    execFileSync('git', args, { cwd: repoRoot, stdio: 'ignore' });
}
