/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import { join, normalize } from 'path';

import { commands, ConfigurationTarget, Uri, workspace } from 'vscode';

async function assertUnchangedTokens(
    fixturesPath: string,
    resultsPath: string,
    treeSitterResultsPath: string,
    fixture: string
) {
    const testFixurePath = join(fixturesPath, fixture);
    const tokenizers = [
        { command: '_workbench.captureSyntaxTokens', resultsPath },
        { command: '_workbench.captureTreeSitterSyntaxTokens', resultsPath: treeSitterResultsPath }
    ];

    await Promise.all(
        tokenizers.map(async (tokenizer) => {
            const data = await commands.executeCommand(tokenizer.command, Uri.file(testFixurePath));

            if (!fs.existsSync(tokenizer.resultsPath)) {
                fs.mkdirSync(tokenizer.resultsPath);
            }
            const resultPath = join(tokenizer.resultsPath, fixture.replace('.', '_') + '.json');
            if (fs.existsSync(resultPath)) {
                const previousData: unknown = JSON.parse(fs.readFileSync(resultPath).toString());
                try {
                    assert.deepStrictEqual(data, previousData);
                } catch (e) {
                    fs.writeFileSync(resultPath, JSON.stringify(data, null, '\t'), { flag: 'w' });
                    if (isTokenArray(data) && isTokenArray(previousData) && data.length === previousData.length) {
                        for (let i = 0; i < data.length; i++) {
                            const d = data[i];
                            const p = previousData[i];
                            if (d.c !== p.c || hasThemeChange(d.r, p.r)) {
                                throw e;
                            }
                        }
                        // different but no tokenization ot color change: no failure
                    } else {
                        throw e;
                    }
                }
            } else {
                fs.writeFileSync(resultPath, JSON.stringify(data, null, '\t'));
            }
        })
    );
}

function isTokenArray(value: unknown): value is { c: string; r: Record<string, unknown> }[] {
    return (
        Array.isArray(value) &&
        value.every(
            (token: unknown) =>
                token !== null &&
                typeof token === 'object' &&
                'c' in token &&
                typeof token.c === 'string' &&
                'r' in token &&
                token.r !== null &&
                typeof token.r === 'object'
        )
    );
}

function hasThemeChange(d: Record<string, unknown>, p: Record<string, unknown>): boolean {
    const keys = Object.keys(d);
    for (const key of keys) {
        if (d[key] !== p[key]) {
            return true;
        }
    }
    return false;
}

suite('colorization', () => {
    const testPath = normalize(join(__dirname, '../test'));
    const fixturesPath = join(testPath, 'colorize-fixtures');
    const resultsPath = join(testPath, 'colorize-results');
    const treeSitterResultsPath = join(testPath, 'colorize-tree-sitter-results');
    let originalSettingValues: unknown[];

    suiteSetup(async function () {
        originalSettingValues = [
            workspace.getConfiguration('editor.experimental').get('preferTreeSitter.typescript'),
            workspace.getConfiguration('editor.experimental').get('preferTreeSitter.ini'),
            workspace.getConfiguration('editor.experimental').get('preferTreeSitter.regex'),
            workspace.getConfiguration('editor.experimental').get('preferTreeSitter.css')
        ];
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.typescript', true, ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.ini', true, ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.regex', true, ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.css', true, ConfigurationTarget.Global);
    });
    suiteTeardown(async function () {
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.typescript', originalSettingValues[0], ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.ini', originalSettingValues[1], ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.regex', originalSettingValues[2], ConfigurationTarget.Global);
        await workspace
            .getConfiguration('editor.experimental')
            .update('preferTreeSitter.css', originalSettingValues[3], ConfigurationTarget.Global);
    });

    for (const fixture of fs.readdirSync(fixturesPath)) {
        test(`colorize: ${fixture}`, async function () {
            await commands.executeCommand('workbench.action.closeAllEditors');
            await assertUnchangedTokens(fixturesPath, resultsPath, treeSitterResultsPath, fixture);
        });
    }

    // The snapshot comparison above ignores scope changes that don't change a color, which a
    // regression of this scope wouldn't.
    test('diff: scopes the index line of SHA-1 and SHA-256 diffs', async () => {
        await commands.executeCommand('workbench.action.closeAllEditors');
        const tokens = await commands.executeCommand<{ c: string; t: string }[]>(
            '_workbench.captureSyntaxTokens',
            Uri.file(join(fixturesPath, 'test.diff'))
        );
        assert.deepStrictEqual(
            tokens.filter((token) => token.c.startsWith('index ')).map((token) => token.t),
            ['source.diff meta.diff.index.git', 'source.diff meta.diff.index.git']
        );
    });
});
