/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import {
    autorun,
    debouncedObservable,
    derived,
    observableSignalFromEvent,
    observableValue,
    runOnChange
} from '@vswork/core/common/observable.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { observableCodeEditor } from '@vswork/editor/browser/observableCodeEditor.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { CursorChangeReason } from '@vswork/editor/common/cursorEvents.js';
import { CodeActionController } from '@vswork/editor/contrib/codeAction/browser/codeActionController.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { observableConfigValue } from '@vswork/platform/observable/common/platformObservableUtils.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { IChatEntitlementService } from '../../../services/chat/common/chatEntitlementService.js';
import { CTX_INLINE_CHAT_AFFORDANCE_VISIBLE, InlineChatConfigKeys } from '../common/inlineChat.js';
import { InlineChatAffordanceWidget } from './inlineChatAffordanceWidget.js';
import { IInlineChatSessionService } from './inlineChatSessionService.js';

type InlineChatAffordanceEvent = { mode: string; id: string; commandId: string };

type InlineChatAffordanceClassification = {
    mode: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The affordance mode: editor.' };
    id: {
        classification: 'SystemMetaData';
        purpose: 'FeatureInsight';
        comment: 'UUID to correlate shown and selected events.';
    };
    commandId: {
        classification: 'SystemMetaData';
        purpose: 'FeatureInsight';
        comment: 'The command that was executed.';
    };
    owner: 'jrieken';
    comment: 'Tracks when the inline chat affordance is shown or selected.';
};

export class InlineChatAffordance extends Disposable {
    readonly #editor: ICodeEditor;
    readonly #instantiationService: IInstantiationService;
    readonly #selectionData = observableValue<Selection | undefined>(this, undefined);

    constructor(
        editor: ICodeEditor,
        @IInstantiationService instantiationService: IInstantiationService,
        @IConfigurationService configurationService: IConfigurationService,
        @IChatEntitlementService chatEntiteldService: IChatEntitlementService,
        @IInlineChatSessionService
        inlineChatSessionService: IInlineChatSessionService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IContextKeyService contextKeyService: IContextKeyService
    ) {
        super();
        this.#editor = editor;
        this.#instantiationService = instantiationService;

        const editorObs = observableCodeEditor(this.#editor);
        const affordance = observableConfigValue<'off' | 'editor'>(
            InlineChatConfigKeys.Affordance,
            'off',
            configurationService
        );
        const debouncedSelection = debouncedObservable(editorObs.cursorSelection, 500);

        const selectionData = this.#selectionData;

        const ctxAffordanceVisible = CTX_INLINE_CHAT_AFFORDANCE_VISIBLE.bindTo(contextKeyService);
        this._store.add({ dispose: () => ctxAffordanceVisible.reset() });

        let explicitSelection = false;
        let affordanceId: string | undefined;

        this._store.add(
            runOnChange(editorObs.selections, (value, _prev, events) => {
                explicitSelection = events.every((e) => e.reason === CursorChangeReason.Explicit);
                if (!value || value.length !== 1 || value[0].isEmpty() || !explicitSelection) {
                    selectionData.set(undefined, undefined);
                }
            })
        );

        this._store.add(
            autorun((r) => {
                const value = debouncedSelection.read(r);
                if (
                    !value ||
                    value.isEmpty() ||
                    !explicitSelection ||
                    this.#editor.getModel()?.getValueInRange(value).match(/^\s+$/)
                ) {
                    selectionData.set(undefined, undefined);
                    affordanceId = undefined;
                    return;
                }
                affordanceId = generateUuid();
                const mode = affordance.read(undefined);
                if (mode === 'editor') {
                    telemetryService.publicLog2<InlineChatAffordanceEvent, InlineChatAffordanceClassification>(
                        'inlineChatAffordance/shown',
                        { mode, id: affordanceId, commandId: '' }
                    );
                }
                selectionData.set(value, undefined);
            })
        );

        this._store.add(
            autorun((r) => {
                if (chatEntiteldService.sentimentObs.read(r).hidden) {
                    selectionData.set(undefined, undefined);
                }
            })
        );

        const hasSessionObs = derived((r) => {
            observableSignalFromEvent(this, inlineChatSessionService.onDidChangeSessions).read(r);
            const model = editorObs.model.read(r);
            return model ? inlineChatSessionService.getSessionByTextModel(model.uri) !== undefined : false;
        });

        this._store.add(
            autorun((r) => {
                if (hasSessionObs.read(r)) {
                    selectionData.set(undefined, undefined);
                }
            })
        );

        // Hide when the editor context menu shows
        this._store.add(
            this.#editor.onContextMenu(() => {
                selectionData.set(undefined, undefined);
            })
        );

        // Hide when the editor loses focus (e.g., switching tabs in notebooks)
        this._store.add(
            autorun((r) => {
                if (!editorObs.isFocused.read(r)) {
                    selectionData.set(undefined, undefined);
                }
            })
        );

        this._store.add(
            autorun((r) => {
                const sel = selectionData.read(r);
                const mode = affordance.read(r);
                ctxAffordanceVisible.set(sel !== undefined && mode === 'editor');
            })
        );

        const editorAffordance = this.#instantiationService.createInstance(
            InlineChatAffordanceWidget,
            this.#editor,
            derived((r) => (affordance.read(r) === 'editor' ? selectionData.read(r) : undefined))
        );
        this._store.add(editorAffordance);

        this._store.add(
            editorAffordance.onDidRunAction((commandId) => {
                if (affordanceId) {
                    telemetryService.publicLog2<InlineChatAffordanceEvent, InlineChatAffordanceClassification>(
                        'inlineChatAffordance/selected',
                        { mode: affordance.get(), id: affordanceId, commandId }
                    );
                }
            })
        );

        this._store.add(
            autorun((r) => {
                const mode = affordance.read(r);
                const hideWithSelection = mode === 'editor';
                const controller = CodeActionController.get(this.#editor);
                if (controller) {
                    controller.onlyLightBulbWithEmptySelection = hideWithSelection;
                }
            })
        );
    }

    dismiss(): void {
        this.#selectionData.set(undefined, undefined);
    }
}
