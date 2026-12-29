/* SPDX-License-Identifier: MIT */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';

import type { RawSourceMap } from 'source-map';

import { linkModules, runtimePath } from '../../../src/core/build/layout.ts';
import { clientFiles } from '../../../src/core/build/transpile.ts';

export function parseSourceMap(text: string): RawSourceMap {
    const map: unknown = JSON.parse(text);
    assert.ok(map && typeof map === 'object');
    assert.ok('sources' in map && Array.isArray(map.sources));
    assert.ok('mappings' in map && typeof map.mappings === 'string');
    return map as RawSourceMap;
}

export function stageSources(target: 'bundle-test' | 'resource-test' | 'standalone-test') {
    const cwd = path.resolve(import.meta.dirname, '../../../src');
    const root = path.resolve(cwd, '..', `out-src-${target}`);
    fs.rmSync(root, { recursive: true, force: true });
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ extends: '../build/config/tsconfig.json' }));
    const { sources, resources } = clientFiles(['*/tests/**'], cwd);
    for (const file of [...sources, ...resources]) {
        const source = path.relative(cwd, file).replaceAll('\\', '/');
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
