/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse } from 'jsonc-parser';
import * as vscode from 'vscode';

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

export function readExtensionSetting(document: vscode.TextDocument, ...path: string[]): unknown {
    let value: unknown = parse(document.getText());
    for (const key of path) {
        if (!isObject(value)) return undefined;
        value = value[key];
    }
    return value;
}

export function provideInstalledExtensionProposals(
    existing: unknown,
    additionalText: string,
    range: vscode.Range,
    includeBuiltinExtensions: boolean
): vscode.CompletionItem[] {
    if (Array.isArray(existing)) {
        const extensions = includeBuiltinExtensions
            ? vscode.extensions.all
            : vscode.extensions.all.filter(
                  (e) => !(e.id.startsWith('vscode.') || e.id === 'Microsoft.vscode-markdown')
              );
        const knownExtensionProposals = extensions.filter((e) => existing.indexOf(e.id) === -1);
        if (knownExtensionProposals.length) {
            return knownExtensionProposals.map((e) => {
                const item = new vscode.CompletionItem(e.id);
                const insertText = `"${e.id}"${additionalText}`;
                item.kind = vscode.CompletionItemKind.Value;
                item.insertText = insertText;
                item.range = range;
                item.filterText = insertText;
                return item;
            });
        } else {
            const example = new vscode.CompletionItem(vscode.l10n.t('Example'));
            example.insertText = '"vscode.csharp"';
            example.kind = vscode.CompletionItemKind.Value;
            example.range = range;
            return [example];
        }
    }
    return [];
}
