/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { Emitter } from '@vswork/core/common/event.js';
import {
    appendEscapedMarkdownCodeBlockFence,
    appendEscapedMarkdownInlineCode
} from '@vswork/core/common/htmlContent.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';

import { IChatSideChatService } from '../../../../common/chatSideChatService.js';
import { IChatConfirmationButton } from '../chatConfirmationWidget.js';

export class ChatTerminalToolExplanation extends Disposable {
    private isExplaining = false;
    private readonly onDidChangeDisablement = this._register(new Emitter<boolean>());

    constructor(
        private readonly sessionResource: URI,
        private readonly sourceTurnId: string | undefined,
        private readonly getCommand: () => string,
        @IChatSideChatService
        private readonly sideChatService: IChatSideChatService,
        @INotificationService
        private readonly notificationService: INotificationService
    ) {
        super();
    }

    get button(): Omit<IChatConfirmationButton<() => Promise<void>>, 'moreActions'> | undefined {
        if (!this.sideChatService.canAskInSideChat(this.sessionResource)) {
            return undefined;
        }
        return {
            label: localize('tool.explain', 'Explain'),
            tooltip: localize('tool.explain.detail', 'Explain this command in a side chat'),
            data: () => this.explain(),
            isSecondary: true,
            disabled: this.isExplaining,
            onDidChangeDisablement: this.onDidChangeDisablement.event
        };
    }

    async explain(): Promise<void> {
        if (this.isExplaining || this._store.isDisposed) {
            return;
        }
        this.isExplaining = true;
        this.onDidChangeDisablement.fire(true);
        try {
            const command = this.getCommand().trim();
            const formattedCommand = /[\r\n]/.test(command)
                ? appendEscapedMarkdownCodeBlockFence(command, '')
                : appendEscapedMarkdownInlineCode(command);
            await this.sideChatService.askInSideChat(
                this.sessionResource,
                localize(
                    'tool.explain.query',
                    'Explain what this terminal command will do. Do not run it.\n\n{0}',
                    formattedCommand
                ),
                undefined,
                { sourceTurnId: this.sourceTurnId, includeSourceContext: false }
            );
        } catch (error) {
            this.notificationService.error(
                localize('tool.explain.failed', 'The side chat could not be started: {0}', toErrorMessage(error))
            );
        } finally {
            this.isExplaining = false;
            if (!this._store.isDisposed) {
                this.onDidChangeDisablement.fire(false);
            }
        }
    }
}
