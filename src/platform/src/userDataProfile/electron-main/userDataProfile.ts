/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';

import { refineServiceDecorator } from '../../instantiation/common/instantiation.js';
import { IAnyWorkspaceIdentifier, IEmptyWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import {
    IUserDataProfile,
    IUserDataProfilesService,
    WillCreateProfileEvent,
    WillRemoveProfileEvent
} from '../common/userDataProfile.js';
import { UserDataProfilesService } from '../node/userDataProfile.js';

export const IUserDataProfilesMainService = refineServiceDecorator<
    IUserDataProfilesService,
    IUserDataProfilesMainService
>(IUserDataProfilesService);
export interface IUserDataProfilesMainService extends IUserDataProfilesService {
    getProfileForWorkspace(workspaceIdentifier: IAnyWorkspaceIdentifier): IUserDataProfile | undefined;
    unsetWorkspace(workspaceIdentifier: IAnyWorkspaceIdentifier, transient?: boolean): void;
    getAssociatedEmptyWindows(): IEmptyWorkspaceIdentifier[];
    readonly onWillCreateProfile: Event<WillCreateProfileEvent>;
    readonly onWillRemoveProfile: Event<WillRemoveProfileEvent>;
}

export class UserDataProfilesMainService extends UserDataProfilesService implements IUserDataProfilesMainService {
    getAssociatedEmptyWindows(): IEmptyWorkspaceIdentifier[] {
        const emptyWindows: IEmptyWorkspaceIdentifier[] = [];
        for (const id of this.profilesObject.emptyWindows.keys()) {
            emptyWindows.push({ id });
        }
        return emptyWindows;
    }
}
