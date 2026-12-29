/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import {
    IUserDataAutoSyncService,
    SyncOptions,
    UserDataSyncError
} from '@vswork/platform/userDataSync/common/userDataSync.js';

class UserDataAutoSyncService implements IUserDataAutoSyncService {
    declare readonly _serviceBrand: undefined;

    private readonly channel: IChannel;
    get onError(): Event<UserDataSyncError> {
        return Event.map(this.channel.listen<Error>('onError'), (e) => UserDataSyncError.toUserDataSyncError(e));
    }

    constructor(@ISharedProcessService sharedProcessService: ISharedProcessService) {
        this.channel = sharedProcessService.getChannel('userDataAutoSync');
    }

    triggerSync(sources: string[], options?: SyncOptions): Promise<void> {
        return this.channel.call('triggerSync', [sources, options]);
    }

    turnOn(): Promise<void> {
        return this.channel.call('turnOn');
    }

    turnOff(everywhere: boolean): Promise<void> {
        return this.channel.call('turnOff', [everywhere]);
    }
}

registerSingleton(IUserDataAutoSyncService, UserDataAutoSyncService, InstantiationType.Delayed);
