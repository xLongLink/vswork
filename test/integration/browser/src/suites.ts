/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const cwd = resolve(__dirname, '../../../..');
const args = process.argv.slice(2);
const {
    values: { browser }
} = parseArgs({ args, strict: false, options: { browser: { type: 'string' } } });

function run(...command: string[]) {
    execFileSync(process.execPath, command, { cwd, stdio: 'inherit' });
}

function suite(name: string, workspace: string, tests = 'test', ...options: string[]) {
    const extension = join(cwd, 'web/extensions', name);
    console.log(`### ${name} (${tests})`);
    run(
        'test/integration/browser/src/index.ts',
        '--workspacePath',
        resolve(extension, workspace),
        '--extensionDevelopmentPath',
        extension,
        '--extensionTestsPath',
        join(extension, 'out', tests),
        ...options,
        ...args
    );
}

run('run', '--bun', 'playwright', 'install', browser === 'firefox' || browser === 'webkit' ? browser : 'chromium');
suite('vscode-api-tests', 'testWorkspace', 'singlefolder-tests', '--enable-proposed-api=vscode.vscode-api-tests');
suite(
    'vscode-api-tests',
    'testworkspace.code-workspace',
    'workspace-tests',
    '--enable-proposed-api=vscode.vscode-api-tests'
);
suite('typescript-language-features', 'test-workspace', 'test/unit');
suite('markdown-language-features', 'test-workspace');
suite('emmet', 'test-workspace');

const workspaces = mkdtempSync(join(tmpdir(), 'vswork-web-'));
try {
    for (const name of ['git', 'ipynb', 'configuration-editing']) {
        const workspace = join(workspaces, name);
        mkdirSync(workspace);
        suite(name, workspace);
    }
} finally {
    rmSync(workspaces, { recursive: true, force: true });
}
