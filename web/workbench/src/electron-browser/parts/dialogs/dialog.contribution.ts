/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { Lazy } from '@vswork/core/common/lazy.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogHandler, IDialogResult, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { createNativeAboutDialogDetails } from '@vswork/platform/dialogs/electron-browser/dialog.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

import { BrowserDialogHandler } from '../../../browser/parts/dialogs/dialogHandler.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { IDialogsModel, IDialogViewItem, showAboutDialog } from '../../../common/dialogs.js';
import { DialogService } from '../../../services/dialogs/common/dialogService.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { NativeDialogHandler } from './dialogHandler.js';

export class DialogHandlerContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.dialogHandler';

    private nativeImpl: Lazy<IDialogHandler>;
    private browserImpl: Lazy<IDialogHandler>;

    private model: IDialogsModel;
    private currentDialog: IDialogViewItem | undefined;

    constructor(
        @IConfigurationService private configurationService: IConfigurationService,
        @IDialogService private dialogService: IDialogService,
        @ILogService logService: ILogService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IProductService private productService: IProductService,
        @IClipboardService clipboardService: IClipboardService,
        @INativeHostService private nativeHostService: INativeHostService,
        @IWorkbenchEnvironmentService
        private environmentService: IWorkbenchEnvironmentService,
        @IRemoteAgentService
        private readonly remoteAgentService: IRemoteAgentService
    ) {
        super();

        this.browserImpl = new Lazy(() => instantiationService.createInstance(BrowserDialogHandler));
        this.nativeImpl = new Lazy(() => new NativeDialogHandler(logService, nativeHostService, clipboardService));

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
                // Confirm
                if (this.currentDialog.args.confirmArgs) {
                    const args = this.currentDialog.args.confirmArgs;
                    result =
                        this.useCustomDialog || args?.confirmation.custom
                            ? await this.browserImpl.value.confirm(args.confirmation)
                            : await this.nativeImpl.value.confirm(args.confirmation);
                }

                // Input (custom only)
                else if (this.currentDialog.args.inputArgs) {
                    const args = this.currentDialog.args.inputArgs;
                    result = await this.browserImpl.value.input(args.input);
                }

                // Prompt
                else if (this.currentDialog.args.promptArgs) {
                    const args = this.currentDialog.args.promptArgs;
                    result =
                        this.useCustomDialog || args?.prompt.custom
                            ? await this.browserImpl.value.prompt(args.prompt)
                            : await this.nativeImpl.value.prompt(args.prompt);
                }

                // About
                else {
                    const aboutDialogDetails = createNativeAboutDialogDetails(
                        this.productService,
                        await this.nativeHostService.getOSProperties()
                    );

                    await showAboutDialog(
                        this.useCustomDialog ? this.browserImpl.value : this.nativeImpl.value,
                        aboutDialogDetails,
                        this.remoteAgentService
                    );
                }
            } catch (error) {
                result = toError(error);
            }

            this.currentDialog.close(result);
            this.currentDialog = undefined;
        }
    }

    private get useCustomDialog(): boolean {
        return (
            this.configurationService.getValue('window.dialogStyle') === 'custom' ||
            // Use the custom dialog while driven so that the driver can interact with it
            !!this.environmentService.enableSmokeTestDriver
        );
    }
}

registerWorkbenchContribution2(
    DialogHandlerContribution.ID,
    DialogHandlerContribution,
    WorkbenchPhase.BlockStartup // Block to allow for dialogs to show before restore finished
);
