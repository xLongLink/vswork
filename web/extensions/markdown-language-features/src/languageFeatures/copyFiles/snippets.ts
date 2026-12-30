/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Resolves variables in a VS Code snippet style string
 */
export function resolveSnippet(snippetString: string, vars: ReadonlyMap<string, string>): string {
    return snippetString.replaceAll(
        /(?<escape>\\\$)|(?<!\\)\$\{(?<name>\w+)(?:\/(?<pattern>(?:\\\/|[^}])+?)\/(?<replacement>(?:\\\/|[^}])+?)\/)?\}/g,
        (match, escape: string | undefined, name: string, pattern?: string, replacement?: string) => {
            if (escape) {
                return '$';
            }

            const entry = vars.get(name);
            if (typeof entry !== 'string') {
                return match;
            }

            if (pattern && replacement) {
                return entry.replace(
                    new RegExp(replaceTransformEscapes(pattern)),
                    replaceTransformEscapes(replacement)
                );
            }

            return entry;
        }
    );
}

function replaceTransformEscapes(str: string): string {
    return str.replaceAll(/\\\//g, '/');
}
