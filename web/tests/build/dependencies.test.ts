/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import fs from 'fs';
import { suite, test } from 'node:test';
import os from 'os';
import path from 'path';

import { getProductionDependencies, toFlatProductionDependencies } from '../../build/core/dependencies.ts';

suite('dependencies', () => {
    test('keeps conflicting versions nested and excludes development dependencies', (t) => {
        const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-package-')));
        t.after(() => fs.rmSync(root, { recursive: true, force: true }));
        const write = (folder: string, manifest: object) => {
            const dir = path.join(root, folder);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
        };
        write('', { dependencies: { a: '1', b: '1' }, devDependencies: { tool: '1' } });
        write('node_modules/a', { dependencies: { b: '2' } });
        write('node_modules/a/node_modules/b', { version: '2' });
        write('node_modules/b', { version: '1' });
        write('node_modules/tool', {});
        const artifacts = new Map(
            getProductionDependencies(root).map((dep) => [path.relative(root, dep.folder), dep.source])
        );
        assert.equal(artifacts.size, 3);
        assert.equal(
            artifacts.get(path.join('node_modules', 'a', 'node_modules', 'b')),
            path.join(root, 'node_modules/a/node_modules/b')
        );
        fs.rmSync(path.join(root, 'node_modules/b'), { recursive: true });
        assert.deepEqual(
            getProductionDependencies(root, { a: '1' }).map(({ source }) => path.relative(root, source)),
            [path.join('node_modules', 'a'), path.join('node_modules', 'a', 'node_modules', 'b')]
        );
        assert.throws(() => getProductionDependencies(root), /Missing dependency b/);
    });

    test("packages dependencies flat, wherever the workspace or Bun's virtual store installed them", () => {
        const remote = path.join(os.tmpdir(), 'remote');
        const store = path.join(remote, 'node_modules', '.bun');
        const dependencies = [
            {
                folder: path.join(remote, 'web', 'node_modules', 'jschardet'),
                source: path.join(remote, 'web', 'node_modules', 'jschardet')
            },
            {
                folder: path.join(remote, 'node_modules', '@xterm', 'xterm'),
                source: path.join(store, '@xterm+xterm@6.0.0', 'node_modules', '@xterm', 'xterm')
            },
            {
                folder: path.join(remote, 'node_modules', 'katex', 'node_modules', 'commander'),
                source: path.join(remote, 'node_modules', 'katex', 'node_modules', 'commander')
            }
        ];

        assert.deepStrictEqual(
            {
                flat: toFlatProductionDependencies(dependencies).map(({ folder, base, source }) => [
                    path.relative(remote, base),
                    path.relative(base, folder),
                    path.relative(remote, source)
                ]),
                sameName: assert.throws(
                    () =>
                        toFlatProductionDependencies([
                            ...dependencies,
                            {
                                folder: path.join(remote, 'web', 'node_modules', 'commander'),
                                source: path.join(remote, 'web', 'node_modules', 'commander')
                            }
                        ]),
                    /both named commander/
                )
            },
            {
                flat: [
                    ['web', path.join('node_modules', 'jschardet'), path.join('web', 'node_modules', 'jschardet')],
                    [
                        '',
                        path.join('node_modules', '@xterm', 'xterm'),
                        path.join('node_modules', '.bun', '@xterm+xterm@6.0.0', 'node_modules', '@xterm', 'xterm')
                    ],
                    [
                        path.join('node_modules', 'katex'),
                        path.join('node_modules', 'commander'),
                        path.join('node_modules', 'katex', 'node_modules', 'commander')
                    ]
                ],
                sameName: undefined
            }
        );
    });
});
