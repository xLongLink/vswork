/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';

interface MarkdownIt {
    core: { ruler: { push(name: string, rule: () => void): void } };
    use(plugin: KatexPlugin, options: MathOptions): MarkdownIt;
}

interface MathOptions {
    enableFencedBlocks: boolean;
    globalGroup: boolean;
    macros: Record<string, string>;
}

type KatexPlugin = (md: MarkdownIt, options: MathOptions) => void;

declare function require(path: '@vscode/markdown-it-katex'): { default: KatexPlugin };

const markdownMathSetting = 'markdown.math';

export function activate(context: vscode.ExtensionContext) {
    function isEnabled(): boolean {
        const config = vscode.workspace.getConfiguration('markdown');
        return config.get<boolean>('math.enabled', true);
    }

    function getMacros(): { [key: string]: string } {
        const config = vscode.workspace.getConfiguration('markdown');
        return config.get<{ [key: string]: string }>('math.macros', {});
    }

    vscode.workspace.onDidChangeConfiguration(
        (e) => {
            if (e.affectsConfiguration(markdownMathSetting)) {
                vscode.commands.executeCommand('markdown.api.reloadPlugins');
            }
        },
        undefined,
        context.subscriptions
    );

    return {
        extendMarkdownIt(md: MarkdownIt) {
            if (isEnabled()) {
                const katex = require('@vscode/markdown-it-katex').default;
                const settingsMacros = getMacros();
                const options = { enableFencedBlocks: true, globalGroup: true, macros: { ...settingsMacros } };
                md.core.ruler.push('reset-katex-macros', () => {
                    options.macros = { ...settingsMacros };
                });
                return md.use(katex, options);
            }
            return md;
        }
    };
}
