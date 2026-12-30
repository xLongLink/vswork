/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@vswork/core/browser/window.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { BrowserViewStorageScope, IBrowserViewNetwork } from '@vswork/platform/browserView/common/browserView.js';
import {
    IBrowserViewGroupService,
    ipcBrowserViewGroupChannelName
} from '@vswork/platform/browserView/common/browserViewGroup.js';
import { CDPEvent, CDPRequest, CDPResponse } from '@vswork/platform/browserView/common/cdp/types.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';

import { IBrowserViewCDPService } from '../common/browserView.js';

export class BrowserViewCDPService extends Disposable implements IBrowserViewCDPService {
    declare readonly _serviceBrand: undefined;

    private readonly _groupService: IBrowserViewGroupService;

    constructor(@IMainProcessService mainProcessService: IMainProcessService) {
        super();
        const channel = mainProcessService.getChannel(ipcBrowserViewGroupChannelName);
        this._groupService = ProxyChannel.toService<IBrowserViewGroupService>(channel);
    }

    async createSessionGroup(browserId: string, network: IBrowserViewNetwork | undefined): Promise<string> {
        return this._groupService.createGroup(
            { browserIds: [browserId] },
            {
                host: { windowId: mainWindow.vscodeWindowId },
                owner: { type: 'user' },
                session: { scope: BrowserViewStorageScope.Ephemeral, network }
            }
        );
    }

    async destroySessionGroup(groupId: string): Promise<void> {
        await this._groupService.destroyGroup(groupId);
    }

    async sendCDPMessage(groupId: string, message: CDPRequest): Promise<void> {
        await this._groupService.sendCDPMessage(groupId, message);
    }

    onCDPMessage(groupId: string): Event<CDPResponse | CDPEvent> {
        return this._groupService.onDynamicCDPMessage(groupId);
    }

    onDidDestroy(groupId: string): Event<void> {
        return this._groupService.onDynamicDidDestroy(groupId);
    }
}
