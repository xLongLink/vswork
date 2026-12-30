/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { localize } from '@vswork/core/nls.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IExtension } from '@vswork/platform/extensions/common/extensions.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';

import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import {
    ExtensionInstallLocation,
    IExtensionManagementServer,
    IExtensionManagementServerService
} from '../common/extensionManagement.js';
import { NativeExtensionManagementService } from './nativeExtensionManagementService.js';
import { NativeRemoteExtensionManagementService } from './remoteExtensionManagementService.js';

export class ExtensionManagementServerService extends Disposable implements IExtensionManagementServerService {
    declare readonly _serviceBrand: undefined;

    readonly localExtensionManagementServer: IExtensionManagementServer;
    readonly remoteExtensionManagementServer: IExtensionManagementServer | null = null;
    readonly webExtensionManagementServer: IExtensionManagementServer | null = null;

    constructor(
        @ISharedProcessService sharedProcessService: ISharedProcessService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @ILabelService labelService: ILabelService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();
        const localExtensionManagementService = this._register(
            instantiationService.createInstance(
                NativeExtensionManagementService,
                sharedProcessService.getChannel('extensions')
            )
        );
        this.localExtensionManagementServer = {
            extensionManagementService: localExtensionManagementService,
            id: 'local',
            label: localize('local', 'Local')
        };
        const remoteAgentConnection = remoteAgentService.getConnection();
        if (remoteAgentConnection) {
            const extensionManagementService = instantiationService.createInstance(
                NativeRemoteExtensionManagementService,
                remoteAgentConnection.getChannel<IChannel>('extensions'),
                this.localExtensionManagementServer
            );
            this.remoteExtensionManagementServer = {
                id: 'remote',
                extensionManagementService,
                get label() {
                    return (
                        labelService.getHostLabel(Schemas.vscodeRemote, remoteAgentConnection.remoteAuthority) ||
                        localize('remote', 'Remote')
                    );
                }
            };
        }
    }

    getExtensionManagementServer(extension: IExtension): IExtensionManagementServer {
        if (extension.location.scheme === Schemas.file) {
            return this.localExtensionManagementServer;
        }
        if (this.remoteExtensionManagementServer && extension.location.scheme === Schemas.vscodeRemote) {
            return this.remoteExtensionManagementServer;
        }
        throw new Error(`Invalid Extension ${String(extension.location)}`);
    }

    getExtensionInstallLocation(extension: IExtension): ExtensionInstallLocation | null {
        const server = this.getExtensionManagementServer(extension);
        return server === this.remoteExtensionManagementServer
            ? ExtensionInstallLocation.Remote
            : ExtensionInstallLocation.Local;
    }
}

registerSingleton(IExtensionManagementServerService, ExtensionManagementServerService, InstantiationType.Delayed);
