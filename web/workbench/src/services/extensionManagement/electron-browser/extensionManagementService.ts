/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IDownloadService } from '@vswork/platform/download/common/download.js';
import {
    IAllowedExtensionsService,
    IExtensionGalleryService,
    ILocalExtension,
    InstallOptions
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { IExtensionsScannerService } from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IUserDataSyncEnablementService } from '@vswork/platform/userDataSync/common/userDataSync.js';
import { IWorkspaceTrustRequestService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { IExtensionManifestPropertiesService } from '../../extensions/common/extensionManifestPropertiesService.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import {
    IExtensionManagementServer,
    IExtensionManagementServerService,
    IWorkbenchExtensionManagementService
} from '../common/extensionManagement.js';
import { ExtensionManagementService as BaseExtensionManagementService } from '../common/extensionManagementService.js';

export class ExtensionManagementService extends BaseExtensionManagementService {
    constructor(
        @INativeWorkbenchEnvironmentService
        private readonly environmentService: INativeWorkbenchEnvironmentService,
        @IExtensionManagementServerService
        extensionManagementServerService: IExtensionManagementServerService,
        @IExtensionGalleryService extensionGalleryService: IExtensionGalleryService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IConfigurationService configurationService: IConfigurationService,
        @IProductService productService: IProductService,
        @IDownloadService downloadService: IDownloadService,
        @IUserDataSyncEnablementService
        userDataSyncEnablementService: IUserDataSyncEnablementService,
        @IDialogService dialogService: IDialogService,
        @IWorkspaceTrustRequestService
        workspaceTrustRequestService: IWorkspaceTrustRequestService,
        @IExtensionManifestPropertiesService
        extensionManifestPropertiesService: IExtensionManifestPropertiesService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IExtensionsScannerService
        extensionsScannerService: IExtensionsScannerService,
        @IAllowedExtensionsService
        allowedExtensionsService: IAllowedExtensionsService,
        @IStorageService storageService: IStorageService,
        @ITelemetryService telemetryService: ITelemetryService
    ) {
        super(
            extensionManagementServerService,
            extensionGalleryService,
            userDataProfileService,
            userDataProfilesService,
            configurationService,
            productService,
            downloadService,
            userDataSyncEnablementService,
            dialogService,
            workspaceTrustRequestService,
            extensionManifestPropertiesService,
            fileService,
            logService,
            instantiationService,
            extensionsScannerService,
            allowedExtensionsService,
            storageService,
            telemetryService
        );
    }

    protected override async installVSIXInServer(
        vsix: URI,
        server: IExtensionManagementServer,
        options: InstallOptions | undefined
    ): Promise<ILocalExtension> {
        if (
            vsix.scheme === Schemas.vscodeRemote &&
            server === this.extensionManagementServerService.localExtensionManagementServer
        ) {
            const downloadedLocation = joinPath(this.environmentService.tmpDir, generateUuid());
            await this.downloadService.download(vsix, downloadedLocation, 'extensionManagement.downloadRemoteVsix');
            vsix = downloadedLocation;
        }
        return super.installVSIXInServer(vsix, server, options);
    }
}

registerSingleton(IWorkbenchExtensionManagementService, ExtensionManagementService, InstantiationType.Delayed);
