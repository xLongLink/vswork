/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '@vswork/core/common/async.js';
import * as platform from '@vswork/core/common/platform.js';
import {
    IExtensionsScannerService,
    toExtensionDescription
} from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
export class CachedExtensionScanner {
    private readonly result = new DeferredPromise<IExtensionDescription[]>();
    readonly scannedExtensions = this.result.p;

    constructor(@IExtensionsScannerService private readonly scanner: IExtensionsScannerService) {}

    async startScanningExtensions(): Promise<void> {
        try {
            const extensions = await this.scanner.scanSystemExtensions({ language: platform.language });
            await this.result.complete(extensions.map((extension) => toExtensionDescription(extension, false)));
        } catch (error) {
            await this.result.error(error);
        }
    }
}
