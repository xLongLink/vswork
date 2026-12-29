/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/common/extensionsProfileScannerService.js';
import {
    IExtensionsScannerService,
    NativeExtensionsScannerService
} from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';

export class ExtensionsScannerService extends NativeExtensionsScannerService implements IExtensionsScannerService {
    constructor(
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IExtensionsProfileScannerService
        extensionsProfileScannerService: IExtensionsProfileScannerService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService,
        @INativeEnvironmentService environmentService: INativeEnvironmentService,
        @IProductService productService: IProductService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super(
            URI.file(environmentService.builtinExtensionsPath),
            URI.file(environmentService.extensionsPath),
            environmentService.userHome,
            userDataProfileService.currentProfile,
            userDataProfilesService,
            extensionsProfileScannerService,
            fileService,
            logService,
            environmentService,
            productService,
            uriIdentityService,
            instantiationService
        );
    }
}

registerSingleton(IExtensionsScannerService, ExtensionsScannerService, InstantiationType.Delayed);
