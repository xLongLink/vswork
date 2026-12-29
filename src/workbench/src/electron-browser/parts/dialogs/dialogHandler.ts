/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { renderAsPlaintext } from '@vswork/core/browser/markdownRenderer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { localize } from '@vswork/core/nls.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import {
    AbstractDialogHandler,
    IAsyncPromptResult,
    IConfirmation,
    IConfirmationResult,
    IPrompt
} from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';

export class NativeDialogHandler extends AbstractDialogHandler {
    constructor(
        @ILogService private readonly logService: ILogService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IClipboardService private readonly clipboardService: IClipboardService
    ) {
        super();
    }

    /**
     * Native Electron message boxes have no Markdown rendering capability, so
     * a Markdown `detail` is degraded to its plain-text equivalent rather than
     * shown with raw Markdown/link syntax.
     */
    private toNativeDetail(detail: string | IMarkdownString | undefined): string | undefined {
        return typeof detail === 'object' ? renderAsPlaintext(detail) : detail;
    }

    async prompt<T>(prompt: IPrompt<T>): Promise<IAsyncPromptResult<T>> {
        this.logService.trace('DialogService#prompt', prompt.message);

        const buttons = this.getPromptButtons(prompt);

        const { response, checkboxChecked } = await this.nativeHostService.showMessageBox({
            type: this.getDialogType(prompt.type),
            title: prompt.title,
            message: prompt.message,
            detail: this.toNativeDetail(prompt.detail),
            buttons,
            cancelId: prompt.cancelButton ? buttons.length - 1 : -1 /* Disabled */,
            checkboxLabel: prompt.checkbox?.label,
            checkboxChecked: prompt.checkbox?.checked,
            targetWindowId: getActiveWindow().vscodeWindowId
        });

        return this.getPromptResult(prompt, response, checkboxChecked);
    }

    async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
        this.logService.trace('DialogService#confirm', confirmation.message);

        const buttons = this.getConfirmationButtons(confirmation);

        const { response, checkboxChecked } = await this.nativeHostService.showMessageBox({
            type: this.getDialogType(confirmation.type) ?? 'question',
            title: confirmation.title,
            message: confirmation.message,
            detail: this.toNativeDetail(confirmation.detail),
            buttons,
            cancelId: buttons.length - 1,
            checkboxLabel: confirmation.checkbox?.label,
            checkboxChecked: confirmation.checkbox?.checked,
            targetWindowId: getActiveWindow().vscodeWindowId
        });

        return { confirmed: response === 0, checkboxChecked };
    }

    input(): never {
        throw new Error('Unsupported'); // we have no native API for password dialogs in Electron
    }

    async about(title: string, details: string, detailsToCopy: string): Promise<void> {
        const { response } = await this.nativeHostService.showMessageBox({
            type: 'info',
            message: title,
            detail: `\n${details}`,
            buttons: [
                localize({ key: 'copy', comment: ['&& denotes a mnemonic'] }, '&&Copy'),
                localize('okButton', 'OK')
            ],
            targetWindowId: getActiveWindow().vscodeWindowId
        });

        if (response === 0) {
            this.clipboardService.writeText(detailsToCopy)?.catch(onUnexpectedError);
        }
    }
}
