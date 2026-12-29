/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import {
    IExtensionGalleryService,
    IGlobalExtensionEnablementService
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@vswork/platform/extensionManagement/common/extensionStorage.js';
import { migrateUnsupportedExtensions } from '@vswork/platform/extensionManagement/common/unsupportedExtensionsMigration.js';
import { INativeServerExtensionManagementService } from '@vswork/platform/extensionManagement/node/extensionManagementService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

export class ExtensionsContributions extends Disposable {
    constructor(
        @INativeServerExtensionManagementService
        private readonly extensionManagementService: INativeServerExtensionManagementService,
        @IExtensionGalleryService
        private readonly extensionGalleryService: IExtensionGalleryService,
        @IExtensionStorageService
        private readonly extensionStorageService: IExtensionStorageService,
        @IGlobalExtensionEnablementService
        private readonly extensionEnablementService: IGlobalExtensionEnablementService,
        @IUserDataProfilesService
        private readonly userDataProfilesService: IUserDataProfilesService,
        @IStorageService storageService: IStorageService,
        @ILogService private readonly logService: ILogService
    ) {
        super();

        extensionManagementService
            .cleanUp()
            .catch((error) => logService.error('Error while cleaning up extensions', error));

        this.migrateUnsupportedExtensions().catch((error) =>
            logService.error('Error while migrating unsupported extensions', error)
        );
        ExtensionStorageService.removeOutdatedExtensionVersions(extensionManagementService, storageService)?.catch(
            onUnexpectedError
        );
    }

    private async migrateUnsupportedExtensions(): Promise<void> {
        for (const profile of this.userDataProfilesService.profiles) {
            await migrateUnsupportedExtensions(
                profile,
                this.extensionManagementService,
                this.extensionGalleryService,
                this.extensionStorageService,
                this.extensionEnablementService,
                this.logService
            );
        }
    }
}
