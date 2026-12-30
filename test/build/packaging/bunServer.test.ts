/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import packageJson from '../../../package.json' with { type: 'json' };

const cwd = resolve(import.meta.dirname, '../../..');
const options = { cwd, env: { ...process.env, VSCODE_DEV: '1' }, encoding: 'utf8', timeout: 20000 } as const;

test('Bun server resolves declared packages from the server install and leaves unrelated imports alone', (t) => {
    const root = mkdtempSync(join(tmpdir(), 'vswork-server-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const modules = join(root, 'node_modules');
    const pkg = join(modules, 'minimist');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { minimist: '*', missing: '*' } }));
    writeFileSync(
        join(pkg, 'package.json'),
        JSON.stringify({ exports: { '.': { import: './server.mjs', require: './server.cjs' } } })
    );
    writeFileSync(join(pkg, 'server.mjs'), `export default 'server copy';`);
    writeFileSync(join(pkg, 'server.cjs'), `module.exports = 'commonjs';`);
    const output = execFileSync(
        'bun',
        [
            '-e',
            `
		import { devInjectNodeModuleLookupPath } from './web/core/src/bootstrap-node.ts';
		devInjectNodeModuleLookupPath(${JSON.stringify(modules)});
		console.log((await import('minimist')).default, require('minimist'), typeof (await import('semver')).valid);
	`
        ],
        options
    );
    assert.equal(output.trim(), 'server copy commonjs function');
});

test('Bun server CLI prints the product version and exits without an active window message listener', () => {
    const result = execFileSync(
        'bun',
        ['--tsconfig-override=build/config/tsconfig.json', 'api/server/src/server-main.ts', '--version'],
        options
    );
    assert.equal(result.split(/\r?\n/)[0], packageJson.version);
});
