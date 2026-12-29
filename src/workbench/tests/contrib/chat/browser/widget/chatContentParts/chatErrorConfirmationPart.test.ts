/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IMarkdownRenderer } from '@vswork/platform/markdown/browser/markdownRenderer.js';

import { IChatAccessibilityService, IChatWidgetService } from '../../../../../../src/contrib/chat/browser/chat.js';
import { IChatContentPartRenderContext } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/chatContentParts.js';
import { ChatErrorConfirmationContentPart } from '../../../../../../src/contrib/chat/browser/widget/chatContentParts/chatErrorConfirmationPart.js';
import {
    ChatErrorLevel,
    IChatSendRequestOptions,
    IChatService
} from '../../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatModel, IChatRequestModel } from '../../../../../../src/contrib/chat/common/model/chatModel.js';
import {
    IChatErrorDetailsPart,
    IChatResponseViewModel
} from '../../../../../../src/contrib/chat/common/model/chatViewModel.js';
import { IChatAgentData } from '../../../../../../src/contrib/chat/common/participants/chatAgents.js';
import { workbenchInstantiationService } from '../../../../../browser/workbenchTestServices.js';

suite('ChatErrorConfirmationContentPart', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const kind of ['runtime resume', 'policy retry'] as const) {
        test(`${kind} resends the saved request once through its selected agent`, async () => {
            const data = kind === 'runtime resume' ? { agentHostResumeTurn: true } : undefined;
            const preserveRequestId = kind === 'runtime resume' ? true : undefined;
            const label = kind === 'runtime resume' ? 'Try Again' : 'Retry';
            const sessionResource = URI.parse('test://session');
            const request = upcastPartial<IChatRequestModel>({ id: 'turn-1' });
            const resend = new DeferredPromise<void>();
            let resendCallCount = 0;
            let resendCall:
                | {
                      requestId: string;
                      options: IChatSendRequestOptions | undefined;
                      preserveRequestId: boolean | undefined;
                  }
                | undefined;
            let acceptedSession: URI | undefined;
            const chatService = new (class extends mock<IChatService>() {
                override getSession(): IChatModel {
                    return upcastPartial<IChatModel>({ getRequests: () => [request] });
                }

                override resendRequest(
                    request: IChatRequestModel,
                    options?: IChatSendRequestOptions,
                    preserveRequestId?: boolean
                ): Promise<void> {
                    return asPromise(() => {
                        resendCallCount++;
                        resendCall = { requestId: request.id, options, preserveRequestId };
                        void resend.complete();
                    });
                }
            })();
            const instantiationService = workbenchInstantiationService(undefined, store);
            instantiationService.stub(IChatService, chatService);
            instantiationService.stub(
                IChatWidgetService,
                new (class extends mock<IChatWidgetService>() {
                    override getWidgetBySessionResource() {
                        return undefined;
                    }
                })()
            );
            instantiationService.stub(
                IChatAccessibilityService,
                new (class extends mock<IChatAccessibilityService>() {
                    override acceptRequest(resource: URI): void {
                        acceptedSession = resource;
                    }
                })()
            );
            const renderer = upcastPartial<IMarkdownRenderer>({
                render: (markdown) => {
                    const element = mainWindow.document.createElement('div');
                    element.textContent = markdown.value;
                    return { element, dispose() {} };
                }
            });
            const element = upcastPartial<IChatResponseViewModel>({
                setVote() {},
                sessionResource,
                requestId: request.id,
                agent: upcastPartial<IChatAgentData>({ id: 'agent-host-copilot' })
            });
            const errorDetails = upcastPartial<IChatErrorDetailsPart>({
                kind: 'errorDetails',
                errorDetails: { message: 'Failed' },
                isLast: true
            });
            const part = store.add(
                instantiationService.createInstance(
                    ChatErrorConfirmationContentPart,
                    ChatErrorLevel.Error,
                    new MarkdownString('Failed'),
                    errorDetails,
                    [
                        { label, data, resend: true, preserveRequestId },
                        { label: 'Try Another Way', data, resend: true, preserveRequestId }
                    ],
                    renderer,
                    upcastPartial<IChatContentPartRenderContext>({ element })
                )
            );
            mainWindow.document.body.appendChild(part.domNode);
            store.add(toDisposable(() => part.domNode.remove()));

            const buttons = [...part.domNode.querySelectorAll<HTMLElement>('.monaco-button')];
            assert.strictEqual(buttons.length, 2);
            buttons[0].click();
            buttons[0].click();
            buttons[1].click();
            await resend.p;

            assert.deepStrictEqual(
                {
                    labels: buttons.map((button) => button.textContent),
                    roles: buttons.map((button) => button.getAttribute('role')),
                    acceptedSession: acceptedSession?.toString(),
                    resendCallCount,
                    resendCall
                },
                {
                    labels: [label, 'Try Another Way'],
                    roles: ['button', 'button'],
                    acceptedSession: sessionResource.toString(),
                    resendCallCount: 1,
                    resendCall: {
                        requestId: request.id,
                        options: {
                            acceptedConfirmationData: [data],
                            agentId: 'agent-host-copilot',
                            slashCommand: undefined
                        },
                        preserveRequestId
                    }
                }
            );
        });
    }
});
