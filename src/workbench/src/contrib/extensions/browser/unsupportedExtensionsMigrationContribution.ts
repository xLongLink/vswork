/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import {
    IExtensionGalleryService,
    IGlobalExtensionEnablementService
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { IExtensionStorageService } from '@vswork/platform/extensionManagement/common/extensionStorage.js';
import { migrateUnsupportedExtensions } from '@vswork/platform/extensionManagement/common/unsupportedExtensionsMigration.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IExtensionManagementServerService } from '../../../services/extensionManagement/common/extensionManagement.js';

export class UnsupportedExtensionsMigrationContrib implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.unsupportedExtensionsMigrationContrib';

    constructor(
        @IExtensionManagementServerService
        extensionManagementServerService: IExtensionManagementServerService,
        @IExtensionGalleryService extensionGalleryService: IExtensionGalleryService,
        @IExtensionStorageService extensionStorageService: IExtensionStorageService,
        @IGlobalExtensionEnablementService
        extensionEnablementService: IGlobalExtensionEnablementService,
        @ILogService logService: ILogService
    ) {
        // Unsupported extensions are not migrated for local extension management server, because it is done in shared process
        if (extensionManagementServerService.remoteExtensionManagementServer) {
            migrateUnsupportedExtensions(
                undefined,
                extensionManagementServerService.remoteExtensionManagementServer.extensionManagementService,
                extensionGalleryService,
                extensionStorageService,
                extensionEnablementService,
                logService
            )?.catch(onUnexpectedError);
        }
        if (extensionManagementServerService.webExtensionManagementServer) {
            migrateUnsupportedExtensions(
                undefined,
                extensionManagementServerService.webExtensionManagementServer.extensionManagementService,
                extensionGalleryService,
                extensionStorageService,
                extensionEnablementService,
                logService
            )?.catch(onUnexpectedError);
        }
    }
}
