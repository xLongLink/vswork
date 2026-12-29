/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { renderAsPlaintext } from '@vswork/core/browser/markdownRenderer.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { mnemonicButtonLabel } from '@vswork/core/common/labels.js';
import Severity from '@vswork/core/common/severity.js';
import { localize } from '@vswork/core/nls.js';
import {
    AbstractDialogHandler,
    DialogType,
    IAsyncPromptResult,
    IConfirmation,
    IConfirmationResult,
    IInput,
    IInputResult,
    IPrompt
} from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { BrowserDialogHandler } from '@vswork/workbench/browser/parts/dialogs/dialogHandler.js';
import { isPhoneLayout } from '@vswork/workbench/browser/parts/sessions/mobileLayout.js';
import { IWorkbenchLayoutService } from '@vswork/workbench/services/layout/browser/layoutService.js';

import { IMobileDialogSheetButton, showMobileDialogSheet } from './mobileDialogSheet.js';

/**
 * Dialog handler for the Agents window that renders confirmations and prompts
 * as native bottom sheets on phone layout, and otherwise delegates to the
 * standard {@link BrowserDialogHandler}.
 *
 * Because every `IDialogService.confirm` / `prompt` call (sessions-layer or
 * inherited from chat / workbench) flows through a single handler, routing it
 * here gives every modal a phone-appropriate presentation without converting
 * call sites one by one. Text input and the about dialog keep the desktop
 * rendering for now.
 */
export class MobileAwareDialogHandler extends AbstractDialogHandler {
    private readonly _desktop: BrowserDialogHandler;

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @IWorkbenchLayoutService
        private readonly _layoutService: IWorkbenchLayoutService
    ) {
        super();
        this._desktop = instantiationService.createInstance(BrowserDialogHandler);
    }

    async confirm(confirmation: IConfirmation): Promise<IConfirmationResult> {
        if (!isPhoneLayout(this._layoutService)) {
            return this._desktop.confirm(confirmation);
        }

        const labels = this.getConfirmationButtons(confirmation); // [primary, cancel]
        const cancelIndex = labels.length - 1;
        const { button, checkboxChecked } = await showMobileDialogSheet(this._layoutService, {
            title: this._titleFor(confirmation.type),
            message: confirmation.message,
            detail: this._toSheetDetail(confirmation.detail),
            buttons: this._toSheetButtons(labels, cancelIndex),
            defaultButtonIndex: cancelIndex,
            checkbox: confirmation.checkbox
        });

        return { confirmed: button === 0, checkboxChecked };
    }

    async prompt<T>(prompt: IPrompt<T>): Promise<IAsyncPromptResult<T>> {
        if (!isPhoneLayout(this._layoutService)) {
            return this._desktop.prompt(prompt);
        }

        const labels = this.getPromptButtons(prompt);
        const cancelIndex = prompt.cancelButton ? labels.length - 1 : -1;
        const { button, checkboxChecked } = await showMobileDialogSheet(this._layoutService, {
            title: this._titleFor(prompt.type),
            message: prompt.message,
            detail: this._toSheetDetail(prompt.detail),
            buttons: this._toSheetButtons(labels, cancelIndex),
            defaultButtonIndex: cancelIndex >= 0 ? cancelIndex : 0,
            checkbox: prompt.checkbox
        });

        return this.getPromptResult(prompt, button, checkboxChecked);
    }

    // Text input and the about dialog keep the desktop rendering for now.
    input(input: IInput): Promise<IInputResult> {
        return this._desktop.input(input);
    }

    about(title: string, details: string, detailsToCopy: string): Promise<void> {
        return this._desktop.about(title, details, detailsToCopy);
    }

    private _toSheetButtons(labels: string[], cancelIndex: number): IMobileDialogSheetButton[] {
        return labels.map((label, index) => ({
            label: mnemonicButtonLabel(label, true),
            isCancel: index === cancelIndex
        }));
    }

    /**
     * The mobile bottom sheet renders `detail` as plain text, so a Markdown
     * detail is degraded to its plain-text equivalent rather than shown with
     * raw Markdown/link syntax.
     */
    private _toSheetDetail(detail: string | IMarkdownString | undefined): string | undefined {
        return typeof detail === 'object' ? renderAsPlaintext(detail) : detail;
    }

    private _titleFor(type: Severity | DialogType | undefined): string {
        switch (this.getDialogType(type)) {
            case 'error':
                return localize('mobileDialog.error', 'Error');
            case 'warning':
                return localize('mobileDialog.warning', 'Warning');
            default:
                return localize('mobileDialog.confirm', 'Confirm');
        }
    }
}
