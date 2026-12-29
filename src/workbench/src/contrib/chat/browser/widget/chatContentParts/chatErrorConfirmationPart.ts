/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Button, IButtonOptions } from '@vswork/core/browser/ui/button/button.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMarkdownRenderer } from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { defaultButtonStyles } from '@vswork/platform/theme/browser/defaultStyles.js';

import {
    ChatErrorLevel,
    IChatResponseErrorDetailsConfirmationButton,
    IChatSendRequestOptions,
    IChatService
} from '../../../common/chatService/chatService.js';
import {
    assertIsResponseVM,
    IChatErrorDetailsPart,
    IChatRendererContent
} from '../../../common/model/chatViewModel.js';
import { IChatAccessibilityService, IChatWidgetService } from '../../chat.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
import { ChatErrorWidget } from './chatErrorContentPart.js';

const $ = dom.$;

export class ChatErrorConfirmationContentPart extends Disposable implements IChatContentPart {
    public readonly domNode: HTMLElement;

    constructor(
        kind: ChatErrorLevel,
        content: IMarkdownString,
        private readonly errorDetails: IChatErrorDetailsPart,
        confirmationButtons: IChatResponseErrorDetailsConfirmationButton[],
        renderer: IMarkdownRenderer,
        context: IChatContentPartRenderContext,
        @IInstantiationService instantiationService: IInstantiationService,
        @IChatWidgetService chatWidgetService: IChatWidgetService,
        @IChatService chatService: IChatService,
        @IChatAccessibilityService
        private readonly chatAccessibilityService: IChatAccessibilityService
    ) {
        super();

        const element = context.element;
        assertIsResponseVM(element);

        this.domNode = $('.chat-error-confirmation');
        this.domNode.append(this._register(new ChatErrorWidget(kind, content, renderer)).domNode);

        const buttonOptions: IButtonOptions = { ...defaultButtonStyles };

        const buttonContainer = dom.append(this.domNode, $('.chat-buttons-container'));
        const buttons: Button[] = [];
        let isRunning = false;
        confirmationButtons.forEach((buttonData) => {
            const button = this._register(new Button(buttonContainer, buttonOptions));
            buttons.push(button);
            button.label = buttonData.label;

            this._register(
                button.onDidClick(async () => {
                    if (isRunning) {
                        return;
                    }
                    isRunning = true;
                    buttons.forEach((button) => (button.enabled = false));
                    const prompt = buttonData.label;
                    const options: IChatSendRequestOptions = buttonData.isSecondary
                        ? { rejectedConfirmationData: [buttonData.data] }
                        : { acceptedConfirmationData: [buttonData.data] };
                    try {
                        options.agentId = element.agent?.id;
                        options.slashCommand = element.slashCommand?.name;
                        if (!buttonData.resend) {
                            options.confirmation = buttonData.label;
                        }
                        const widget = chatWidgetService.getWidgetBySessionResource(element.sessionResource);
                        Object.assign(options, widget?.getSelectedModelRequestOptions());
                        Object.assign(options, widget?.getModeRequestOptions());
                        this.chatAccessibilityService.acceptRequest(element.sessionResource);
                        if (buttonData.resend) {
                            const request = chatService
                                .getSession(element.sessionResource)
                                ?.getRequests()
                                .find((request) => request.id === element.requestId);
                            if (!request) {
                                throw new Error(`Cannot resend missing chat request: ${element.requestId}`);
                            }
                            await chatService.resendRequest(request, options, buttonData.preserveRequestId);
                        } else {
                            await chatService.sendRequest(element.sessionResource, prompt, options);
                        }
                    } catch (error) {
                        isRunning = false;
                        buttons.forEach((button) => (button.enabled = true));
                        throw error;
                    }
                })
            );
        });
    }

    hasSameContent(other: IChatRendererContent): boolean {
        return other.kind === this.errorDetails.kind && other.isLast === this.errorDetails.isLast;
    }

    addDisposable(disposable: IDisposable): void {
        this._register(disposable);
    }
}
