/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IDefaultChatAgent } from '@vswork/core/common/product.js';
import {
    IExtensionManagementService,
    InstallOperation
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { IChatWidgetService } from '../chat.js';

export class ChatGettingStartedContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.chatGettingStarted';
    private recentlyInstalled: boolean = false;

    private static readonly hideWelcomeView = 'workbench.chat.hideWelcomeView';

    constructor(
        @IProductService private readonly productService: IProductService,
        @IExtensionService private readonly extensionService: IExtensionService,
        @IExtensionManagementService
        private readonly extensionManagementService: IExtensionManagementService,
        @IStorageService private readonly storageService: IStorageService,
        @IChatWidgetService private readonly chatWidgetService: IChatWidgetService
    ) {
        super();

        const defaultChatAgent = this.productService.defaultChatAgent;
        const hideWelcomeView = this.storageService.getBoolean(
            ChatGettingStartedContribution.hideWelcomeView,
            StorageScope.APPLICATION,
            false
        );
        if (!defaultChatAgent || hideWelcomeView) {
            return;
        }

        this.registerListeners(defaultChatAgent);
    }

    private registerListeners(defaultChatAgent: IDefaultChatAgent): void {
        this._register(
            this.extensionManagementService.onDidInstallExtensions((result) => {
                return asPromise(() => {
                    for (const e of result) {
                        if (
                            ExtensionIdentifier.equals(defaultChatAgent.extensionId, e.identifier.id) &&
                            e.operation === InstallOperation.Install
                        ) {
                            this.recentlyInstalled = true;
                            return;
                        }
                    }
                });
            })
        );

        this._register(
            this.extensionService.onDidChangeExtensionsStatus((event) => {
                return asPromise(() => {
                    for (const ext of event) {
                        if (ExtensionIdentifier.equals(defaultChatAgent.extensionId, ext.value)) {
                            const extensionStatus = this.extensionService.getExtensionsStatus();
                            if (extensionStatus[ext.value].activationTimes && this.recentlyInstalled) {
                                this.onDidInstallChat()?.catch(onUnexpectedError);
                                return;
                            }
                        }
                    }
                });
            })
        );
    }

    private onDidInstallChat() {
        return asPromise(() => {
            this.chatWidgetService.revealWidget()?.catch(onUnexpectedError);

            // Only do this once
            this.storageService.store(
                ChatGettingStartedContribution.hideWelcomeView,
                true,
                StorageScope.APPLICATION,
                StorageTarget.MACHINE
            );
            this.recentlyInstalled = false;
        });
    }
}
