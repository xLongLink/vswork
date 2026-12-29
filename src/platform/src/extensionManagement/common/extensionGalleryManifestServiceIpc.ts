/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Barrier } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IChannelServer } from '@vswork/core/parts/ipc/common/ipc.js';

import { ILogService } from '../../log/common/log.js';
import { IProductService } from '../../product/common/productService.js';
import {
    ExtensionGalleryManifestStatus,
    IExtensionGalleryManifest,
    IExtensionGalleryManifestService
} from './extensionGalleryManifest.js';
import { ExtensionGalleryManifestService } from './extensionGalleryManifestService.js';

export class ExtensionGalleryManifestIPCService
    extends ExtensionGalleryManifestService
    implements IExtensionGalleryManifestService
{
    declare readonly _serviceBrand: undefined;

    private _onDidChangeExtensionGalleryManifest = this._register(new Emitter<IExtensionGalleryManifest | null>());
    override readonly onDidChangeExtensionGalleryManifest = this._onDidChangeExtensionGalleryManifest.event;

    private _onDidChangeExtensionGalleryManifestStatus = this._register(new Emitter<ExtensionGalleryManifestStatus>());
    override readonly onDidChangeExtensionGalleryManifestStatus = this._onDidChangeExtensionGalleryManifestStatus.event;

    private _extensionGalleryManifest: IExtensionGalleryManifest | null | undefined;
    private readonly barrier = new Barrier();

    override get extensionGalleryManifestStatus(): ExtensionGalleryManifestStatus {
        return this._extensionGalleryManifest
            ? ExtensionGalleryManifestStatus.Available
            : ExtensionGalleryManifestStatus.Unavailable;
    }

    constructor(
        server: IChannelServer<unknown>,
        @ILogService private readonly logService: ILogService,
        @IProductService productService: IProductService
    ) {
        super(productService);
        server.registerChannel('extensionGalleryManifest', { listen: () => Event.None, call: this.call.bind(this) });
    }

    private call<T>(context: unknown, command: string, args?: unknown): Promise<T>;
    private async call(
        context: unknown,
        command: string,
        args: Parameters<ExtensionGalleryManifestIPCService['setExtensionGalleryManifest']>
    ): Promise<void> {
        if (command !== 'setExtensionGalleryManifest') {
            throw new Error('Invalid call');
        }
        return Promise.resolve(this.setExtensionGalleryManifest(...args));
    }

    override async getExtensionGalleryManifest(): Promise<IExtensionGalleryManifest | null> {
        await this.barrier.wait();
        return this._extensionGalleryManifest ?? null;
    }

    private setExtensionGalleryManifest(
        manifest: IExtensionGalleryManifest | null,
        accessToken: string | undefined,
        serviceIndexUrl: string | undefined
    ): void {
        this.logService.trace(`[Marketplace] Setting manifest ${manifest ? 'available' : 'unavailable'}`);
        this.setAuthorization(accessToken, serviceIndexUrl);
        this._extensionGalleryManifest = manifest;
        this._onDidChangeExtensionGalleryManifest.fire(manifest);
        this._onDidChangeExtensionGalleryManifestStatus.fire(this.extensionGalleryManifestStatus);
        this.barrier.open();
    }
}
