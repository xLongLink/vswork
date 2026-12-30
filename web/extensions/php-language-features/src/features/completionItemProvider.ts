/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    CancellationToken,
    CompletionContext,
    CompletionItem,
    CompletionItemKind,
    CompletionItemProvider,
    Position,
    Range,
    TextDocument,
    workspace
} from 'vscode';

import * as phpGlobalFunctions from './phpGlobalFunctions';
import * as phpGlobals from './phpGlobals';

export default class PHPCompletionItemProvider implements CompletionItemProvider {
    public provideCompletionItems(
        document: TextDocument,
        position: Position,
        _token: CancellationToken,
        context: CompletionContext
    ): Promise<CompletionItem[]> {
        const result: CompletionItem[] = [];

        const shouldProvideCompletionItems = workspace.getConfiguration('php').get<boolean>('suggest.basic', true);
        if (!shouldProvideCompletionItems) {
            return Promise.resolve(result);
        }

        let range = document.getWordRangeAtPosition(position);
        const prefix = range ? document.getText(range) : '';
        if (!range) {
            range = new Range(position, position);
        }

        if (context.triggerCharacter === '>') {
            const twoBeforeCursor = new Position(position.line, Math.max(0, position.character - 2));
            const previousTwoChars = document.getText(new Range(twoBeforeCursor, position));
            if (previousTwoChars !== '->') {
                return Promise.resolve(result);
            }
        }

        const added = new Set<string>();
        const createNewProposal = function (
            kind: CompletionItemKind,
            name: string,
            entry: phpGlobals.IEntry | null
        ): CompletionItem {
            const proposal: CompletionItem = new CompletionItem(name);
            proposal.kind = kind;
            if (entry) {
                if (entry.description) {
                    proposal.documentation = entry.description;
                }
                if (entry.signature) {
                    proposal.detail = entry.signature;
                }
            }
            return proposal;
        };

        const matches = (name: string) => {
            return prefix.length === 0 || (name.length >= prefix.length && name.substr(0, prefix.length) === prefix);
        };

        if (matches('php') && range.start.character >= 2) {
            const twoBeforePosition = new Position(range.start.line, range.start.character - 2);
            const beforeWord = document.getText(new Range(twoBeforePosition, range.start));

            if (beforeWord === '<?') {
                const proposal = createNewProposal(CompletionItemKind.Class, '<?php', null);
                proposal.insertText = '<?php';
                proposal.range = new Range(twoBeforePosition, position);
                result.push(proposal);
                return Promise.resolve(result);
            }
        }

        const addEntries = (entries: phpGlobals.IEntries, kind: CompletionItemKind) => {
            for (const name of Object.keys(entries)) {
                if (matches(name)) {
                    added.add(name);
                    result.push(createNewProposal(kind, name, entries[name]));
                }
            }
        };
        addEntries(phpGlobals.globalvariables, CompletionItemKind.Variable);
        addEntries(phpGlobalFunctions.globalfunctions, CompletionItemKind.Function);
        addEntries(phpGlobals.compiletimeconstants, CompletionItemKind.Field);
        addEntries(phpGlobals.keywords, CompletionItemKind.Keyword);

        const text = document.getText();
        if (prefix[0] === '$') {
            const variableMatch = /\$([a-zA-Z_\x7f-\xff][a-zA-Z0-9_\x7f-\xff]*)/g;
            for (const match of text.matchAll(variableMatch)) {
                const word = match[0];
                if (!added.has(word)) {
                    added.add(word);
                    result.push(createNewProposal(CompletionItemKind.Variable, word, null));
                }
            }
        }
        const functionMatch = /function\s+([a-zA-Z_\x7f-\xff][a-zA-Z0-9_\x7f-\xff]*)\s*\(/g;
        for (const match of text.matchAll(functionMatch)) {
            const word = match[1];
            if (!added.has(word)) {
                added.add(word);
                result.push(createNewProposal(CompletionItemKind.Function, word, null));
            }
        }
        return Promise.resolve(result);
    }
}
