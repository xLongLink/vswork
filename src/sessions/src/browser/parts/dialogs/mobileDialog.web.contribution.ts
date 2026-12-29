/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Lazy } from '@vswork/core/common/lazy.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IDialogHandler, IDialogResult, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { createBrowserAboutDialogDetails } from '@vswork/workbench/browser/parts/dialogs/dialog.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { IDialogsModel, IDialogViewItem } from '@vswork/workbench/common/dialogs.js';
import { DialogService } from '@vswork/workbench/services/dialogs/common/dialogService.js';

import { MobileAwareDialogHandler } from './mobileAwareDialogHandler.js';

/**
 * Agents-window variant of the workbench `DialogHandlerContribution` that
 * drains the shared {@link IDialogsModel} through a {@link MobileAwareDialogHandler},
 * so every confirmation / prompt renders as a bottom sheet on phone layout.
 *
 * Registered in place of the standard web dialog-handler contribution (which
 * the Agents window does not import), so only one handler drains the model.
 */
export class MobileDialogHandlerContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.mobileDialogHandler';

    private readonly model: IDialogsModel;
    private readonly impl: Lazy<IDialogHandler>;

    private currentDialog: IDialogViewItem | undefined;

    constructor(
        @IDialogService private dialogService: IDialogService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IProductService private productService: IProductService
    ) {
        super();

        this.impl = new Lazy(() => instantiationService.createInstance(MobileAwareDialogHandler));
        this.model = (this.dialogService as DialogService).model;

        this._register(
            this.model.onWillShowDialog(() => {
                if (!this.currentDialog) {
                    this.processDialogs()?.catch(onUnexpectedError);
                }
            })
        );

        this.processDialogs()?.catch(onUnexpectedError);
    }

    private async processDialogs(): Promise<void> {
        while (this.model.dialogs.length) {
            this.currentDialog = this.model.dialogs[0];

            let result: IDialogResult | Error | undefined = undefined;
            try {
                if (this.currentDialog.args.confirmArgs) {
                    const args = this.currentDialog.args.confirmArgs;
                    result = await this.impl.value.confirm(args.confirmation);
                } else if (this.currentDialog.args.inputArgs) {
                    const args = this.currentDialog.args.inputArgs;
                    result = await this.impl.value.input(args.input);
                } else if (this.currentDialog.args.promptArgs) {
                    const args = this.currentDialog.args.promptArgs;
                    result = await this.impl.value.prompt(args.prompt);
                } else {
                    const aboutDialogDetails = createBrowserAboutDialogDetails(this.productService);
                    await this.impl.value.about(
                        aboutDialogDetails.title,
                        aboutDialogDetails.details,
                        aboutDialogDetails.detailsToCopy
                    );
                }
            } catch (error) {
                result = error instanceof Error ? error : new Error(getErrorMessage(error));
            }

            this.currentDialog.close(result);
            this.currentDialog = undefined;
        }
    }
}

registerWorkbenchContribution2(
    MobileDialogHandlerContribution.ID,
    MobileDialogHandlerContribution,
    WorkbenchPhase.BlockStartup // Block to allow for dialogs to show before restore finished
);
