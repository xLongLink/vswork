/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type ExecOptionsWithStringEncoding } from 'node:child_process';

import * as vscode from 'vscode';

import type { ICompletionResource } from '../types';
import { getAliasesHelper } from './common';
import { fishBuiltinsCommandDescriptionsCache } from './fishBuiltinsCache';

const commandDescriptionsCache = new Map<string, { shortDescription?: string; description: string; args?: string }>(
    Object.entries(fishBuiltinsCommandDescriptionsCache)
);

export async function getFishGlobals(
    options: ExecOptionsWithStringEncoding,
    _existingCommands?: Set<string>
): Promise<(string | ICompletionResource)[]> {
    return [...(await getAliases(options)), ...getBuiltins()];
}

function getBuiltins(): ICompletionResource[] {
    const completions: ICompletionResource[] = [];

    // Use the cache directly for all commands
    for (const cmd of commandDescriptionsCache.keys()) {
        try {
            const result = getCommandDescription(cmd);
            if (result) {
                completions.push({
                    label: { label: cmd, description: result.description },
                    detail: result.args,
                    documentation: new vscode.MarkdownString(result.documentation),
                    kind: vscode.TerminalCompletionItemKind.Method
                });
            } else {
                console.warn(`Fish command "${cmd}" not found in cache.`);
                completions.push({ label: cmd, kind: vscode.TerminalCompletionItemKind.Method });
            }
        } catch {
            // Ignore errors
            completions.push({ label: cmd, kind: vscode.TerminalCompletionItemKind.Method });
        }
    }

    return completions;
}

export function getCommandDescription(
    command: string
): { documentation?: string; description?: string; args?: string | undefined } | undefined {
    const result = commandDescriptionsCache.get(command);
    if (!result) {
        return undefined;
    }

    if (result.shortDescription) {
        return { description: result.shortDescription, args: result.args, documentation: result.description };
    } else {
        return { description: result.description, args: result.args, documentation: result.description };
    }
}

async function getAliases(options: ExecOptionsWithStringEncoding): Promise<ICompletionResource[]> {
    return getAliasesHelper('fish', ['-ic', 'alias'], /^alias (?<alias>[a-zA-Z0-9.:-]+) (?<resolved>.+)$/, options);
}
