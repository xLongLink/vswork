/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'bun:test';
import assert from 'node:assert/strict';

import { affected, electronSuites } from '../../../.github/scripts/affected.ts';

test('editor changes reach desktop through sessions without selecting sibling agents', () => {
    const { paths } = affected(['src/editor/src/common/model.ts']);
    assert.ok(paths.includes('editor'));
    assert.ok(paths.includes('desktop'));
    assert.ok(paths.includes('server'));
    assert.ok(paths.includes('artcraft'));
    assert.ok(!paths.includes('agents'));
});

test('platform changes include core tests without forcing unrelated suites', () => {
    const { full, paths } = affected(['src/platform/src/common/service.ts']);
    assert.ok(paths.includes('core'));
    assert.equal(full, false);
    assert.ok(!paths.includes('cli'));
});

test('extension packaging changes select workspaces that consume extension build exports', () => {
    const { paths } = affected(['src/extensions/build/package.mts']);
    assert.ok(paths.includes('desktop'));
    assert.ok(paths.includes('web'));
    assert.ok(!paths.includes('cli'));
});

test('ArtCraft build changes also exercise tooling and workbench consumers', () => {
    const { paths } = affected(['src/artcraft/build/install.sh']);
    assert.ok(paths.includes('tooling'));
    assert.ok(paths.includes('workbench'));
    assert.ok(paths.includes('desktop'));
});

test('Cargo inputs run tooling alongside the owning Rust workspace', () => {
    for (const file of ['Cargo.lock', 'Cargo.toml', '.cargo/config.toml', 'build.rs']) {
        const { paths } = affected([`src/cli/${file}`]);
        assert.ok(paths.includes('cli') && paths.includes('tooling'));
        assert.ok(!paths.includes('artcraft'));
    }
    const { paths } = affected(['src/artcraft/editors/wordcraft/editor-only.patch']);
    assert.ok(paths.includes('tooling') && paths.includes('workbench'));
});

test('Electron runs selected consumers and test-only suites, excluding web and non-client jobs', () => {
    const suites = electronSuites(affected(['src/platform/src/common/service.ts']));
    assert.ok(suites.includes('core') && suites.includes('desktop'));
    assert.ok(!suites.includes('web') && !suites.includes('artcraft'));
    assert.deepEqual(electronSuites(affected(['src/cli/build.rs'])), []);
    assert.deepEqual(electronSuites(affected(['README.md'])), []);
    assert.ok(electronSuites(affected(['bun.lock'])).includes('editor'));
});

test('an unavailable Git diff selects the same suites as a scheduled full build', () => {
    const command = [process.execPath, `${import.meta.dirname}/../../../.github/scripts/affected.ts`];
    const env = { ...process.env, GIT_DIR: import.meta.filename };
    const fallback = Bun.spawnSync(command, { env });
    const scheduled = Bun.spawnSync([...command, '--full'], { env });
    assert.equal(fallback.exitCode, 0);
    assert.match(fallback.stdout.toString(), /^full=true$/m);
    assert.deepEqual(fallback.stdout, scheduled.stdout);
});

test('documentation skips builds while shared or unknown paths override a targeted selection', () => {
    const docs = ['README.md', 'docs/setup.md', 'src/resources/readme/logo.png'];
    assert.deepEqual(affected(docs), { full: false, paths: [] });
    const files = [...docs, 'src/cli/src/main.rs'];
    assert.deepEqual(affected(files), { full: false, paths: ['cli'] });
    for (const shared of ['bun.lock', 'src/typings/global.d.ts', 'src/core/src/nls.ts']) {
        assert.ok(affected([...files, shared]).full);
    }
});
