/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { moduleRoots, runtimePath, workspaceDependencies, workspaceManifest } from '../../../web/core/build/layout.ts';
import { clientFiles } from '../../../web/core/build/transpile.ts';

const root = path.resolve(import.meta.dirname, '../../..');

test('components can build from declared dependencies without a production cycle', () => {
    const components = workspaceDependencies(root, [...moduleRoots.keys()]);
    const manifests = new Map(components.map((name) => [name, workspaceManifest(root, name)]));

    const scanner = new Bun.Transpiler({ loader: 'ts' });
    const outputs = new Map<string, string>();
    for (const file of clientFiles([], root).sources) {
        const source = path.relative(root, file).split(path.sep).slice(1).join('/').replaceAll('\\', '/');
        const output = runtimePath(source);
        assert.ok(!outputs.has(output), `Both ${outputs.get(output)} and ${source} emit ${output}`);
        outputs.set(output, source);
        const [name] = source.split('/');
        const pkg = manifests.get(name)!;
        for (const { path: id } of scanner.scanImports(readFileSync(file, 'utf8'))) {
            if (id.startsWith('@vswork/')) {
                const dependency = id.split('/').slice(0, 2).join('/');
                const version =
                    pkg.dependencies[dependency] ??
                    pkg.optionalDependencies?.[dependency] ??
                    (source.startsWith(`${name}/tests/`) ? pkg.devDependencies?.[dependency] : undefined);
                assert.equal(version, 'workspace:*', `${source} imports undeclared ${dependency}`);
            } else if (id.startsWith('.')) {
                const target = path.posix.join(path.posix.dirname(source), id);
                assert.ok(
                    !moduleRoots.has(target.split('/')[0]) || target.startsWith(`${name}/`),
                    `${source} reaches across packages via ${id}`
                );
            }
        }
    }
});

test('headless staging includes the extension host without pulling in the browser shell or Electron', () => {
    const production = workspaceDependencies(root, ['server']);
    assert.ok(production.includes('workbench'));
    assert.ok(!production.includes('web'));
    assert.ok(!production.includes('desktop'));
    assert.ok(workspaceDependencies(root, ['server'], true).includes('web'));
});
