/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { IUserDataSyncUtilService } from '@vswork/platform/userDataSync/common/userDataSync.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';

export class UserDataSyncUtilChannelContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.userDataSyncServices';

    constructor(
        @IUserDataSyncUtilService userDataSyncUtilService: IUserDataSyncUtilService,
        @ISharedProcessService sharedProcessService: ISharedProcessService
    ) {
        super();
        sharedProcessService.registerChannel(
            'userDataSyncUtil',
            ProxyChannel.fromService(userDataSyncUtilService, this._store)
        );
    }
}

registerWorkbenchContribution2(
    UserDataSyncUtilChannelContribution.ID,
    UserDataSyncUtilChannelContribution,
    WorkbenchPhase.BlockStartup
);
