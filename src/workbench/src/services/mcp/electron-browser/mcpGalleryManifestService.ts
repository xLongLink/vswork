/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IMcpGalleryManifestService } from '@vswork/platform/mcp/common/mcpGalleryManifest.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';

import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import { WorkbenchMcpGalleryManifestService } from '../browser/mcpGalleryManifestService.js';

export class McpGalleryManifestService
    extends WorkbenchMcpGalleryManifestService
    implements IMcpGalleryManifestService
{
    constructor(
        @IProductService productService: IProductService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IRequestService requestService: IRequestService,
        @ILogService logService: ILogService,
        @ISharedProcessService sharedProcessService: ISharedProcessService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(productService, remoteAgentService, requestService, logService, configurationService);

        const channel = sharedProcessService.getChannel('mcpGalleryManifest');
        this.getMcpGalleryManifest()
            .then((manifest) => {
                channel.call('setMcpGalleryManifest', [manifest])?.catch(onUnexpectedError);
                this._register(
                    this.onDidChangeMcpGalleryManifest((manifest) => channel.call('setMcpGalleryManifest', [manifest]))
                );
            })
            .catch(onUnexpectedError);
    }
}

registerSingleton(IMcpGalleryManifestService, McpGalleryManifestService, InstantiationType.Eager);
