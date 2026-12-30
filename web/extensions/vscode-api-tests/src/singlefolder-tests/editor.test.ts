/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import {
    Position,
    Range,
    TextDocument,
    TextEditor,
    TextEditorCursorStyle,
    TextEditorLineNumbersStyle,
    Uri,
    window,
    workspace
} from 'vscode';

import { assertNoRpc, closeAllEditors, createRandomFile, deleteFile } from '../utils';

suite('vscode API - editors', () => {
    teardown(async function () {
        assertNoRpc();
        await closeAllEditors();
    });

    function withRandomFileEditor(
        initialContents: string,
        run: (editor: TextEditor, doc: TextDocument) => Thenable<void>
    ): Thenable<boolean> {
        return createRandomFile(initialContents).then((file) => {
            return workspace.openTextDocument(file).then((doc) => {
                return window.showTextDocument(doc).then((editor) => {
                    return run(editor, doc).then((_) => {
                        if (doc.isDirty) {
                            return doc.save().then((saved) => {
                                assert.ok(saved);
                                assert.ok(!doc.isDirty);
                                return deleteFile(file);
                            });
                        } else {
                            return deleteFile(file);
                        }
                    });
                });
            });
        });
    }

    /**
     * Given :
     * This is line 1
     *   |
     *
     * Expect :
     * This is line 1
     *   This is line 2
     *   This is line 3
     *
     * The 3rd line should not be auto-indented, as the edit already
     * contains the necessary adjustment.
     */
    test('make edit', () => {
        return withRandomFileEditor('', (editor, doc) => {
            return editor
                .edit((builder) => {
                    builder.insert(new Position(0, 0), 'Hello World');
                })
                .then((applied) => {
                    assert.ok(applied);
                    assert.strictEqual(doc.getText(), 'Hello World');
                    assert.ok(doc.isDirty);
                });
        });
    });

    test('issue #6281: Edits fail to validate ranges correctly before applying', () => {
        return withRandomFileEditor('Hello world!', (editor, doc) => {
            return editor
                .edit((builder) => {
                    builder.replace(new Range(0, 0, Number.MAX_VALUE, Number.MAX_VALUE), 'new');
                })
                .then((applied) => {
                    assert.ok(applied);
                    assert.strictEqual(doc.getText(), 'new');
                    assert.ok(doc.isDirty);
                });
        });
    });

    test('issue #16573: Extension API: insertSpaces and tabSize are undefined', () => {
        return withRandomFileEditor('Hello world!\n\tHello world!', (editor, _doc) => {
            assert.strictEqual(editor.options.tabSize, 4);
            assert.strictEqual(editor.options.insertSpaces, false);
            assert.strictEqual(editor.options.cursorStyle, TextEditorCursorStyle.Line);
            assert.strictEqual(editor.options.lineNumbers, TextEditorLineNumbersStyle.On);

            editor.options = { tabSize: 2 };

            assert.strictEqual(editor.options.tabSize, 2);
            assert.strictEqual(editor.options.insertSpaces, false);
            assert.strictEqual(editor.options.cursorStyle, TextEditorCursorStyle.Line);
            assert.strictEqual(editor.options.lineNumbers, TextEditorLineNumbersStyle.On);

            editor.options.tabSize = 'invalid';

            assert.strictEqual(editor.options.tabSize, 2);
            assert.strictEqual(editor.options.insertSpaces, false);
            assert.strictEqual(editor.options.cursorStyle, TextEditorCursorStyle.Line);
            assert.strictEqual(editor.options.lineNumbers, TextEditorLineNumbersStyle.On);

            return Promise.resolve();
        });
    });

    test('issue #20757: Overlapping ranges are not allowed!', () => {
        return withRandomFileEditor('Hello world!\n\tHello world!', (editor, _doc) => {
            return editor
                .edit((builder) => {
                    // create two edits that overlap (i.e. are illegal)
                    builder.replace(new Range(0, 0, 0, 2), 'He');
                    builder.replace(new Range(0, 1, 0, 3), 'el');
                })
                .then(
                    (_applied) => {
                        assert.ok(false, 'edit with overlapping ranges should fail');
                    },

                    (_err) => {
                        assert.ok(true, 'edit with overlapping ranges should fail');
                    }
                );
        });
    });

    test('throw when using invalid edit', async function () {
        await withRandomFileEditor('foo', (editor) => {
            return new Promise((resolve, reject) => {
                editor.edit((edit) => {
                    edit.insert(new Position(0, 0), 'bar');
                    setTimeout(() => {
                        try {
                            edit.insert(new Position(0, 0), 'bar');
                            reject(new Error('expected error'));
                        } catch {
                            assert.ok(true);
                            resolve();
                        }
                    }, 0);
                });
            });
        });
    });

    test('editor contents are correctly read (small file)', function () {
        return testEditorContents('/far.js');
    });

    test('editor contents are correctly read (large file)', async function () {
        return testEditorContents('/lorem.txt');
    });

    async function testEditorContents(relativePath: string) {
        const root = workspace.workspaceFolders![0].uri;
        const file = Uri.parse(root.toString() + relativePath);
        const document = await workspace.openTextDocument(file);

        assert.strictEqual(document.getText(), Buffer.from(await workspace.fs.readFile(file)).toString());
    }

    test('extEditor.selection can be empty #18075', async function () {
        await withRandomFileEditor('foo', (editor) => {
            assert.ok(editor.selections.length > 0);

            editor.selections = [];

            assert.strictEqual(editor.selections.length, 1);
            assert.strictEqual(editor.selections[0].start.line, 0);
            assert.strictEqual(editor.selections[0].start.character, 0);
            assert.strictEqual(editor.selections[0].end.line, 0);
            assert.strictEqual(editor.selections[0].end.character, 0);
            return Promise.resolve();
        });
    });
});
