/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { getLocation, parse } from '@vswork/core/common/json.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { Range } from '@vswork/editor/common/core/range.js';
import {
    CompletionContext,
    CompletionItem,
    CompletionItemKind,
    CompletionList
} from '@vswork/editor/common/languages.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { IExtensionManagementService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';

export class ExtensionsCompletionItemsProvider extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.extensionsCompletionItemsProvider';

    constructor(
        @IExtensionManagementService
        private readonly extensionManagementService: IExtensionManagementService,
        @ILanguageFeaturesService languageFeaturesService: ILanguageFeaturesService
    ) {
        super();

        this._register(
            languageFeaturesService.completionProvider.register(
                { language: 'jsonc', pattern: '**/settings.json' },
                {
                    _debugDisplayName: 'extensionsCompletionProvider',
                    provideCompletionItems: async (
                        model: ITextModel,
                        position: Position,
                        _context: CompletionContext,
                        _token: CancellationToken
                    ): Promise<CompletionList> => {
                        const getWordRangeAtPosition = (model: ITextModel, position: Position): Range | null => {
                            const wordAtPosition = model.getWordAtPosition(position);
                            return wordAtPosition
                                ? new Range(
                                      position.lineNumber,
                                      wordAtPosition.startColumn,
                                      position.lineNumber,
                                      wordAtPosition.endColumn
                                  )
                                : null;
                        };

                        const location = getLocation(model.getValue(), model.getOffsetAt(position));
                        const range =
                            getWordRangeAtPosition(model, position) ?? Range.fromPositions(position, position);

                        // extensions.supportUntrustedWorkspaces
                        if (
                            location.path[0] === 'extensions.supportUntrustedWorkspaces' &&
                            location.path.length === 2 &&
                            location.isAtPropertyKey
                        ) {
                            let alreadyConfigured: string[] = [];
                            try {
                                const settings: unknown = parse(model.getValue());
                                if (
                                    settings &&
                                    typeof settings === 'object' &&
                                    'extensions.supportUntrustedWorkspaces' in settings
                                ) {
                                    const configured = settings['extensions.supportUntrustedWorkspaces'];
                                    if (configured && typeof configured === 'object') {
                                        alreadyConfigured = Object.keys(configured);
                                    }
                                }
                            } catch {
                                /* ignore error */
                            }

                            return {
                                suggestions: await this.provideSupportUntrustedWorkspacesExtensionProposals(
                                    alreadyConfigured,
                                    range
                                )
                            };
                        }

                        return { suggestions: [] };
                    }
                }
            )
        );
    }

    private async provideSupportUntrustedWorkspacesExtensionProposals(
        alreadyConfigured: string[],
        range: Range
    ): Promise<CompletionItem[]> {
        const suggestions: CompletionItem[] = [];
        const installedExtensions = (await this.extensionManagementService.getInstalled()).filter(
            (e) => e.manifest.main
        );
        const proposedExtensions = installedExtensions.filter((e) => alreadyConfigured.indexOf(e.identifier.id) === -1);

        if (proposedExtensions.length) {
            suggestions.push(
                ...proposedExtensions.map((e) => {
                    const text = `"${e.identifier.id}": {\n\t"supported": true,\n\t"version": "${e.manifest.version}"\n},`;
                    return {
                        label: e.identifier.id,
                        kind: CompletionItemKind.Value,
                        insertText: text,
                        filterText: text,
                        range
                    };
                })
            );
        } else {
            const text = '"vscode.csharp": {\n\t"supported": true,\n\t"version": "0.0.0"\n},';
            suggestions.push({
                label: localize('exampleExtension', 'Example'),
                kind: CompletionItemKind.Value,
                insertText: text,
                filterText: text,
                range
            });
        }

        return suggestions;
    }
}
