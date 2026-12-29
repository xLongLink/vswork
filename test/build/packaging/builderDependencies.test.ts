/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { compileEditor } from '../../../src/editor/build/compilation.ts';

test('editor builds recheck imports and triple-slash references after signature changes', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'builder-dependencies-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const sources = {
        'global.ts': 'export {}; declare global { interface Settings { value: number } }',
        'model.ts': 'export interface Model { value: number }',
        'value.ts': 'export const value = 1;',
        'reference.ts': '/// <reference path="./global.ts" />\nexport const settings: Settings = { value: 1 };',
        'types.ts': 'import type { Model } from "./model.js"; export const model: Model = { value: 1 };',
        'main.ts': 'import { value } from "./value.js"; export const result: number = value;'
    };
    fs.writeFileSync(
        path.join(root, 'tsconfig.json'),
        JSON.stringify({
            compilerOptions: { target: 'ES2024', module: 'ESNext', outDir: 'out', types: [], skipLibCheck: true }
        })
    );
    function build(changes: Record<string, string>) {
        for (const [file, source] of Object.entries(changes)) {
            fs.writeFileSync(path.join(root, file), source);
        }
        return compileEditor(root).find((file) => file.relative === 'main.js')!;
    }
    const main = build(sources);
    assert.equal(main.sourceMap?.sourcesContent?.[0], sources['main.ts']);
    assert.throws(
        () =>
            build({
                'global.ts': sources['global.ts'].replace('number', 'string'),
                'model.ts': sources['model.ts'].replace('number', 'string'),
                'value.ts': 'export const value = "one";'
            }),
        (error: Error) =>
            ['main.ts', 'reference.ts', 'types.ts'].every((file) => error.message.includes(file)) &&
            error.message.includes('TS2322')
    );
    assert.deepEqual(
        build({ 'global.ts': sources['global.ts'], 'model.ts': sources['model.ts'], 'value.ts': sources['value.ts'] })
            .contents,
        main.contents
    );
});
