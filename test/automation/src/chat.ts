/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Code } from './code';

const CHAT_VIEW = 'div[id="workbench.panel.chat"]';
const CHAT_INPUT_EDITOR = `${CHAT_VIEW} .interactive-input-part .monaco-editor[role="code"]`;
const CHAT_INPUT_EDITOR_FOCUSED = `${CHAT_VIEW} .interactive-input-part .monaco-editor.focused[role="code"]`;
const CHAT_SEND_BUTTON_ENABLED = `${CHAT_VIEW} .chat-input-toolbars > .chat-execute-toolbar .monaco-action-bar .action-item:not(.disabled) > .action-label.codicon-arrow-up-compact`;
const CHAT_RESPONSE = `${CHAT_VIEW} .interactive-item-container.interactive-response`;
const CHAT_RESPONSE_COMPLETE = `${CHAT_RESPONSE}:not(.chat-response-loading)`;

export class Chat {
    constructor(private code: Code) {}

    private get chatInputSelector(): string {
        return `${CHAT_INPUT_EDITOR} ${!this.code.editContextEnabled ? 'textarea' : '.native-edit-context'}`;
    }

    async waitForChatView(): Promise<void> {
        await this.code.waitForElement(CHAT_VIEW);
    }

    async waitForInputFocus(): Promise<void> {
        await this.code.waitForElement(CHAT_INPUT_EDITOR_FOCUSED);
    }

    /**
     * Focuses a chat input by clicking near its bottom-right corner, past the end of its content.
     * Attachments can show as inline pills in the input, and clicking a pill opens its attachment
     * in an editor, so a click at the center could replace the active editor instead.
     */
    private async clickInputPastContent(inputSelector: string): Promise<void> {
        await this.code.waitForElement(inputSelector);
        const box = await this.code.driver.currentPage.locator(inputSelector).first().boundingBox();
        if (!box) {
            throw new Error(`Chat input is not visible: ${inputSelector}`);
        }
        await this.code.waitAndClick(inputSelector, Math.max(box.width - 30, 1), Math.max(box.height - 5, 1));
    }

    async sendMessage(message: string): Promise<void> {
        await this.clickInputPastContent(CHAT_INPUT_EDITOR);

        // Wait for the editor to be focused
        await this.waitForInputFocus();

        // Insert via Monaco's executeEdits rather than character-by-character
        // keypresses so suggestion widgets (e.g. the `[`-triggered chat reference
        // picker) cannot intercept characters and corrupt the prompt.
        // Newlines are replaced with spaces since Enter submits in chat input.
        const sanitizedMessage = message.replace(/\n/g, ' ');
        await this.code.waitForTypeInEditor(this.chatInputSelector, sanitizedMessage);

        // Wait for the send button to be enabled before clicking. The send
        // button stays disabled until the chat participant is fully ready to
        // receive a request — relying on Enter alone is fragile for providers
        // that initialize asynchronously.
        await this.code.waitForElement(CHAT_SEND_BUTTON_ENABLED, undefined, 600);
        await this.code.waitAndClick(CHAT_SEND_BUTTON_ENABLED);
    }

    async waitForResponse(retryCount?: number, expectedCount: number = 1): Promise<void> {
        // Wait until at least `expectedCount` completed (non-loading) response
        // bubbles are present. Using a count-aware wait is needed for follow-up
        // messages: after the first response is complete, a naive
        // `waitForElement` would immediately satisfy on the prior response and
        // miss the in-flight one.
        await this.code.waitForElements(
            CHAT_RESPONSE_COMPLETE,
            false,
            (els) => els.length >= expectedCount,
            retryCount
        );
    }
}
