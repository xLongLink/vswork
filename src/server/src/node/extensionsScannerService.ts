/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/common/extensionsProfileScannerService.js';
import {
    AbstractExtensionsScannerService,
    IExtensionsScannerService,
    Translations
} from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';

import { getNLSConfiguration } from './remoteLanguagePacks.js';

export class ExtensionsScannerService extends AbstractExtensionsScannerService implements IExtensionsScannerService {
    constructor(
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IExtensionsProfileScannerService
        extensionsProfileScannerService: IExtensionsProfileScannerService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService,
        @INativeEnvironmentService
        private readonly nativeEnvironmentService: INativeEnvironmentService,
        @IProductService productService: IProductService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super(
            URI.file(nativeEnvironmentService.builtinExtensionsPath),
            URI.file(nativeEnvironmentService.extensionsPath),
            joinPath(nativeEnvironmentService.userHome, '.vscode-oss-dev', 'extensions', 'control.json'),
            userDataProfilesService.defaultProfile,
            userDataProfilesService,
            extensionsProfileScannerService,
            fileService,
            logService,
            nativeEnvironmentService,
            productService,
            uriIdentityService,
            instantiationService
        );
    }

    protected async getTranslations(language: string): Promise<Translations> {
        const config = await getNLSConfiguration(language, this.nativeEnvironmentService.userDataPath);
        if (config.languagePack) {
            try {
                const content = await this.fileService.readFile(URI.file(config.languagePack.translationsConfigFile));
                return JSON.parse(content.value.toString()) as Translations;
            } catch {
                /* Ignore error */
            }
        }
        return Object.create(null) as Translations;
    }
}
