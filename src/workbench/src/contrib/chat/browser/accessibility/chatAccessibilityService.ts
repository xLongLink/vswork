/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '@vswork/core/browser/markdownRenderer.js';
import { alert, status } from '@vswork/core/browser/ui/aria/aria.js';
import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import {
    Disposable,
    DisposableMap,
    DisposableStore,
    IDisposable,
    MutableDisposable
} from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { runOnChange } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    AccessibilitySignal,
    IAccessibilitySignalService
} from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { AccessibilityProgressSignalScheduler } from '@vswork/platform/accessibilitySignal/browser/progressAccessibilitySignalScheduler.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { AccessibilityVoiceSettingId } from '../../../accessibility/browser/accessibilityConfiguration.js';
import { ElicitationState, IChatElicitationRequest, IChatService } from '../../common/chatService/chatService.js';
import { IChatModel } from '../../common/model/chatModel.js';
import { IChatResponseViewModel } from '../../common/model/chatViewModel.js';
import { IChatAccessibilityService, IChatWidgetService } from '../chat.js';

const CHAT_RESPONSE_PENDING_ALLOWANCE_MS = 4000;
export class ChatAccessibilityService extends Disposable implements IChatAccessibilityService {
    declare readonly _serviceBrand: undefined;

    private _pendingSignalMap: DisposableMap<URI, IDisposable> = this._register(new DisposableMap(new ResourceMap()));

    constructor(
        @IAccessibilitySignalService
        private readonly _accessibilitySignalService: IAccessibilitySignalService,
        @IInstantiationService
        private readonly _instantiationService: IInstantiationService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService,
        @IChatWidgetService private readonly _widgetService: IChatWidgetService,
        @IChatService private readonly _chatService: IChatService
    ) {
        super();
        this._register(
            this._widgetService.onDidBackgroundSession((e) => {
                const session = this._chatService.getSession(e);
                if (!session) {
                    return;
                }
                const requestInProgress = session.requestInProgress.get();
                if (!requestInProgress) {
                    return;
                }
                this.disposeRequest(e);
            })
        );
    }

    acceptRequest(
        uri: URI,
        skipRequestSignal?: boolean,
        model: IChatModel | undefined = this._chatService.getSession(uri)
    ): void {
        if (!skipRequestSignal) {
            this._accessibilitySignalService
                .playSignal(AccessibilitySignal.chatRequestSent, { allowManyInParallel: true })
                ?.catch(onUnexpectedError);
        }
        const store = new DisposableStore();
        const scheduler = store.add(new MutableDisposable<AccessibilityProgressSignalScheduler>());
        const startProgress = () => {
            if (!scheduler.value) {
                scheduler.value = this._instantiationService.createInstance(
                    AccessibilityProgressSignalScheduler,
                    CHAT_RESPONSE_PENDING_ALLOWANCE_MS,
                    undefined
                );
            }
        };
        startProgress();
        if (model) {
            // Reruns cancel the active request right before sending its replacement, so only stop once the model settles as idle.
            const stopIfIdle = store.add(
                new RunOnceScheduler(() => {
                    if (!model.hasActiveRequest.get()) {
                        this._disposeRequestIfCurrent(uri, store);
                    }
                }, 0)
            );
            store.add(
                runOnChange(model.requestInProgress, (inProgress) => (inProgress ? startProgress() : scheduler.clear()))
            );
            store.add(
                runOnChange(model.hasActiveRequest, (active) => (active ? stopIfIdle.cancel() : stopIfIdle.schedule()))
            );
            store.add(Event.once(model.onDidDispose)(() => this._disposeRequestIfCurrent(uri, store)));
        }
        this._pendingSignalMap.set(uri, store);
    }

    private _disposeRequestIfCurrent(uri: URI, store: IDisposable): void {
        if (this._pendingSignalMap.get(uri) === store) {
            this._pendingSignalMap.deleteAndDispose(uri);
        }
    }

    disposeRequest(requestId: URI): void {
        this._pendingSignalMap.deleteAndDispose(requestId);
    }

    acceptResponse(
        response: IChatResponseViewModel | string | undefined,
        requestId: URI,
        isVoiceInput?: boolean
    ): void {
        this._pendingSignalMap.deleteAndDispose(requestId);
        const isPanelChat = typeof response !== 'string';
        const responseContent = typeof response === 'string' ? response : response?.response.toString();
        this._accessibilitySignalService
            .playSignal(AccessibilitySignal.chatResponseReceived, { allowManyInParallel: true })
            ?.catch(onUnexpectedError);
        if (!response || !responseContent) {
            return;
        }
        const plainTextResponse = renderAsPlaintext(new MarkdownString(responseContent));
        const errorDetails = isPanelChat && response.errorDetails ? ` ${response.errorDetails.message}` : '';
        if (!isVoiceInput || this._configurationService.getValue(AccessibilityVoiceSettingId.AutoSynthesize) !== 'on') {
            status(plainTextResponse + errorDetails);
        }
    }
    acceptElicitation(elicitation: IChatElicitationRequest): void {
        if (elicitation.state.get() !== ElicitationState.Pending) {
            return;
        }
        const title = typeof elicitation.title === 'string' ? elicitation.title : elicitation.title.value;
        const message = typeof elicitation.message === 'string' ? elicitation.message : elicitation.message.value;
        alert(title + ' ' + message);
        this._accessibilitySignalService
            .playSignal(AccessibilitySignal.chatUserActionRequired, { allowManyInParallel: true })
            ?.catch(onUnexpectedError);
    }
}
