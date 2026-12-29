/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHotClass } from '@vswork/core/common/hotReloadHelpers.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { autorunWithStore, debouncedObservable, derived, observableFromEvent } from '@vswork/core/common/observable.js';
import Severity from '@vswork/core/common/severity.js';
import { localize } from '@vswork/core/nls.js';
import { isCodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { InlineCompletionsController } from '@vswork/editor/contrib/inlineCompletions/browser/controller/inlineCompletionsController.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IChatEntitlementService } from '../../../services/chat/common/chatEntitlementService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ILanguageStatusService } from '../../../services/languageStatus/common/languageStatusService.js';

export class InlineCompletionLanguageStatusBarContribution extends Disposable implements IWorkbenchContribution {
    public static readonly hot = createHotClass(this);

    public static Id = 'vs.contrib.inlineCompletionLanguageStatusBarContribution';
    public static readonly languageStatusBarDisposables = new Set<DisposableStore>();

    private _activeEditor;
    private _state;
    private _sentiment;

    constructor(
        @ILanguageStatusService
        private readonly _languageStatusService: ILanguageStatusService,
        @IEditorService private readonly _editorService: IEditorService,
        @IChatEntitlementService
        private readonly _chatEntitlementService: IChatEntitlementService
    ) {
        super();

        this._activeEditor = observableFromEvent(
            this,
            _editorService.onDidActiveEditorChange,
            () => this._editorService.activeTextEditorControl
        );
        this._sentiment = this._chatEntitlementService.sentimentObs;
        this._state = derived(this, (reader) => {
            const editor = this._activeEditor.read(reader);
            if (!editor || !isCodeEditor(editor)) {
                return undefined;
            }

            const c = InlineCompletionsController.get(editor);
            const model = c?.model.read(reader);
            if (!model) {
                return undefined;
            }

            return { model, status: debouncedObservable(model.status, 300) };
        });

        this._register(
            autorunWithStore((reader, store) => {
                // Do not show the Copilot icon in the language status when AI features are disabled
                const sentiment = this._sentiment.read(reader);
                if (sentiment.hidden) {
                    return;
                }

                const state = this._state.read(reader);
                if (!state) {
                    return;
                }

                const status = state.status.read(reader);

                const statusMap: Record<typeof status, { shortLabel: string; label: string; loading: boolean }> = {
                    loading: {
                        shortLabel: '',
                        label: localize('inlineSuggestionLoading', 'Loading...'),
                        loading: true
                    },
                    ghostText: {
                        shortLabel: '$(lightbulb)',
                        label: '$(copilot) ' + localize('inlineCompletionAvailable', 'Inline completion available'),
                        loading: false
                    },
                    inlineEdit: {
                        shortLabel: '$(lightbulb-sparkle)',
                        label: '$(copilot) ' + localize('inlineEditAvailable', 'Inline edit available'),
                        loading: false
                    },
                    noSuggestion: {
                        shortLabel: '$(circle-slash)',
                        label:
                            '$(copilot) ' + localize('noInlineSuggestionAvailable', 'No inline suggestion available'),
                        loading: false
                    }
                };

                store.add(
                    this._languageStatusService.addStatus({
                        accessibilityInfo: undefined,
                        busy: statusMap[status].loading,
                        command: undefined,
                        detail: localize('inlineSuggestionsSmall', 'Inline suggestions'),
                        id: 'inlineSuggestions',
                        label: { value: statusMap[status].label, shortValue: statusMap[status].shortLabel },
                        name: localize('inlineSuggestions', 'Inline Suggestions'),
                        selector: { pattern: state.model.textModel.uri.fsPath },
                        severity: Severity.Info,
                        source: 'inlineSuggestions'
                    })
                );
            })
        );
    }
}
