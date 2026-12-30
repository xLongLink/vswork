/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';

import { extractFile, listPackage, statFile } from 'asar';

import { BuildFile } from '../../../web/core/build/buildFiles.ts';
import { createAsar } from '../../../web/desktop/build/asar.ts';

test('ASAR unpacks hidden binaries but excludes hidden files from skipping and duplication', async (t) => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'asar-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const archive = path.join(root, 'modules.asar');
    const files = [
        'pkg/.native/.addon.node',
        'pkg/.hidden.mk',
        'pkg/build.mk',
        'pkg/index.js',
        'pkg/.secret.js',
        'pkg/lib.wasm'
    ];
    const input = files.map(
        (file) => new BuildFile({ path: path.join('node_modules', file), contents: Buffer.from(file) })
    );
    const output = Readable.from(input).pipe(
        createAsar(
            path.resolve('node_modules'),
            ['**/*.node', '**/*.wasm'],
            ['**/*.mk'],
            ['node_modules/pkg/**'],
            archive
        )
    );
    const external: string[] = [];
    for await (const file of output) {
        assert.ok(file instanceof BuildFile);
        if (file.path === archive) {
            await writeFile(archive, file.contents);
        } else {
            external.push(file.path.startsWith(root + path.sep) ? path.relative(root, file.path) : file.relative);
        }
    }
    assert.deepEqual(
        external.map((file) => file.replaceAll('\\', '/')),
        [
            'modules.asar.unpacked/pkg/.native/.addon.node',
            'node_modules/pkg/build.mk',
            'node_modules/pkg/index.js',
            'node_modules/pkg/lib.wasm',
            'modules.asar.unpacked/pkg/lib.wasm'
        ]
    );
    assert.partialDeepStrictEqual(statFile(archive, path.join('pkg', '.native', '.addon.node')), { unpacked: true });
    assert.equal(listPackage(archive).includes(path.join(path.sep, 'pkg', 'build.mk')), false);
    for (const file of ['.hidden.mk', 'index.js', '.secret.js']) {
        assert.equal(extractFile(archive, path.join('pkg', file)).toString(), `pkg/${file}`);
    }
});
