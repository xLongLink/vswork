/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'bun:test';
import assert from 'node:assert/strict';

import { affected } from '../affected.ts';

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

test('ArtCraft build changes also exercise tooling and workbench consumers', () => {
    const { paths } = affected(['src/artcraft/build/install.sh']);
    assert.ok(paths.includes('tooling'));
    assert.ok(paths.includes('workbench'));
    assert.ok(paths.includes('desktop'));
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
