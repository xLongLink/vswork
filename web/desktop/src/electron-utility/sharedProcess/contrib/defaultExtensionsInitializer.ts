/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { dirname, join } from '@vswork/core/common/path.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { INativeServerExtensionManagementService } from '@vswork/platform/extensionManagement/node/extensionManagementService.js';
import {
    FileOperationResult,
    IFileService,
    IFileStat,
    toFileOperationResult
} from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

const defaultExtensionsInitStatusKey = 'initializing-default-extensions';

export class DefaultExtensionsInitializer extends Disposable {
    constructor(
        @INativeEnvironmentService
        private readonly environmentService: INativeEnvironmentService,
        @INativeServerExtensionManagementService
        private readonly extensionManagementService: INativeServerExtensionManagementService,
        @IStorageService storageService: IStorageService,
        @IFileService private readonly fileService: IFileService,
        @ILogService private readonly logService: ILogService,
        @IProductService private readonly productService: IProductService
    ) {
        super();

        if (isWindows && storageService.getBoolean(defaultExtensionsInitStatusKey, StorageScope.APPLICATION, true)) {
            storageService.store(defaultExtensionsInitStatusKey, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
            this.initializeDefaultExtensions()
                .then(() =>
                    storageService.store(
                        defaultExtensionsInitStatusKey,
                        false,
                        StorageScope.APPLICATION,
                        StorageTarget.MACHINE
                    )
                )
                .catch(onUnexpectedError);
        }
    }

    private async initializeDefaultExtensions(): Promise<void> {
        const extensionsLocation = this.getDefaultExtensionVSIXsLocation();
        let stat: IFileStat;
        try {
            stat = await this.fileService.resolve(extensionsLocation);
            if (!stat.children) {
                this.logService.debug('There are no default extensions to initialize', extensionsLocation.toString());
                return;
            }
        } catch (error) {
            if (error instanceof Error && toFileOperationResult(error) === FileOperationResult.FILE_NOT_FOUND) {
                this.logService.debug('There are no default extensions to initialize', extensionsLocation.toString());
                return;
            }
            this.logService.error('Error initializing extensions', error);
            return;
        }

        const vsixs = stat.children.filter((child) => child.name.toLowerCase().endsWith('.vsix'));
        if (vsixs.length === 0) {
            this.logService.debug('There are no default extensions to initialize', extensionsLocation.toString());
            return;
        }

        this.logService.info('Initializing default extensions', extensionsLocation.toString());
        await Promise.all(
            vsixs.map(async (vsix) => {
                this.logService.info('Installing default extension', vsix.resource.toString());
                try {
                    await this.extensionManagementService.install(vsix.resource, {
                        donotIncludePackAndDependencies: true,
                        keepExisting: false
                    });
                    this.logService.info('Default extension installed', vsix.resource.toString());
                } catch (error) {
                    this.logService.error(
                        'Error installing default extension',
                        vsix.resource.toString(),
                        getErrorMessage(error)
                    );
                }
            })
        );
        this.logService.info('Default extensions initialized', extensionsLocation.toString());
    }

    private getDefaultExtensionVSIXsLocation(): URI {
        if (this.productService.win32VersionedUpdate) {
            // appRoot = C:\Users\<name>\AppData\Local\Programs\Microsoft VS Code Insiders\<version>\resources\app
            // extensionsPath = C:\Users\<name>\AppData\Local\Programs\Microsoft VS Code Insiders\<version>\bootstrap\extensions
            return URI.file(
                join(dirname(dirname(dirname(this.environmentService.appRoot))), 'bootstrap', 'extensions')
            );
        } else {
            // appRoot = C:\Users\<name>\AppData\Local\Programs\Microsoft VS Code Insiders\resources\app
            // extensionsPath = C:\Users\<name>\AppData\Local\Programs\Microsoft VS Code Insiders\bootstrap\extensions
            return URI.file(join(dirname(dirname(this.environmentService.appRoot)), 'bootstrap', 'extensions'));
        }
    }
}
