/* SPDX-License-Identifier: MIT */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';

import type { RawSourceMap } from 'source-map';

import { linkModules, runtimePath } from '../../../web/core/build/layout.ts';
import { clientFiles } from '../../../web/core/build/transpile.ts';

export function parseSourceMap(text: string): RawSourceMap {
    const map: unknown = JSON.parse(text);
    assert.ok(map && typeof map === 'object');
    assert.ok('sources' in map && Array.isArray(map.sources));
    assert.ok('mappings' in map && typeof map.mappings === 'string');
    return map as RawSourceMap;
}

export function stageSources(scope: 'workbench' | 'resources' | 'bootstrap') {
    const repo = path.resolve(import.meta.dirname, '../../..');
    const cwd = repo;
    const tmp = path.join(repo, '.build/tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const stage = fs.mkdtempDisposableSync(path.join(tmp, 'bundle-test-'));
    after(() => stage.remove());
    const root = stage.path;
    const config = path.join(repo, 'build/config/tsconfig.json');
    fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ extends: config }));
    const { sources, resources } = clientFiles(
        ['*/tests/**'],
        cwd,
        scope === 'bootstrap' ? ['core', 'desktop', 'platform'] : undefined
    );
    const files = scope === 'resources' ? resources : scope === 'bootstrap' ? sources : [...sources, ...resources];
    for (const file of files) {
        const source = path.relative(cwd, file).split(path.sep).slice(1).join('/').replaceAll('\\', '/');
        const destination = path.join(root, runtimePath(source));
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        if (file.endsWith('.ts')) {
            fs.writeFileSync(destination, linkModules(source, fs.readFileSync(file, 'utf8')));
        } else {
            fs.copyFileSync(file, destination);
        }
    }
    return root;
}
