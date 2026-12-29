/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize2 } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { SnippetController2 } from '@vswork/editor/contrib/snippet/browser/snippetController2.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { pickSnippet } from '../snippetPicker.js';
import { ISnippetsService } from '../snippets.js';
import { Snippet } from '../snippetsFile.js';
import { SnippetEditorAction } from './abstractSnippetsActions.js';

export async function getSurroundableSnippets(
    snippetsService: ISnippetsService,
    model: ITextModel,
    position: Position,
    includeDisabledSnippets: boolean
): Promise<Snippet[]> {
    const { lineNumber, column } = position;
    model.tokenization.tokenizeIfCheap(lineNumber);
    const languageId = model.getLanguageIdAtPosition(lineNumber, column);

    const allSnippets = await snippetsService.getSnippets(languageId, model.uri, {
        includeNoPrefixSnippets: true,
        includeDisabledSnippets
    });
    return allSnippets.filter((snippet) => snippet.usesSelection);
}

export class SurroundWithSnippetEditorAction extends SnippetEditorAction {
    static readonly options = {
        id: 'editor.action.surroundWithSnippet',
        title: localize2('label', 'Surround with Snippet...')
    };

    constructor() {
        super({
            ...SurroundWithSnippetEditorAction.options,
            precondition: ContextKeyExpr.and(EditorContextKeys.writable, EditorContextKeys.hasNonEmptySelection),
            f1: true
        });
    }

    async runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor) {
        if (!editor.hasModel()) {
            return;
        }

        const instaService = accessor.get(IInstantiationService);
        const snippetsService = accessor.get(ISnippetsService);
        const clipboardService = accessor.get(IClipboardService);

        const model = editor.getModel();
        const snippets = await getSurroundableSnippets(snippetsService, model, editor.getPosition(), true);
        if (!snippets.length) {
            return;
        }

        const snippet = await instaService.invokeFunction(pickSnippet, snippets, model.uri);
        if (!snippet) {
            return;
        }

        let clipboardText: string | undefined;
        if (snippet.needsClipboard) {
            clipboardText = await clipboardService.readText();
        }

        editor.focus();
        SnippetController2.get(editor)?.insert(snippet.codeSnippet, { clipboardText });
        snippetsService.updateUsageTimestamp(snippet);
    }
}
