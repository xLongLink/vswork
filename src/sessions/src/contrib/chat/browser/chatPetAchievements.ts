/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IWorkbenchContribution } from '@vswork/workbench/common/contributions.js';
import {
    ChatPetAchievementIds,
    hasChatPetImageAttachment
} from '@vswork/workbench/contrib/chat/browser/chatPetAchievements.js';
import { IChatPetService } from '@vswork/workbench/contrib/chat/browser/chatPetService.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';

export class SessionsChatPetAchievementContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.contrib.chatPetAchievements';

    constructor(
        @ISessionsManagementService
        sessionsManagementService: ISessionsManagementService,
        @IChatPetService chatPetService: IChatPetService
    ) {
        super();
        chatPetService.unlockAchievement(ChatPetAchievementIds.AgentsWindowOpened);
        this._register(
            sessionsManagementService.onDidSendRequest((event) => {
                chatPetService.unlockAchievement(ChatPetAchievementIds.FirstChatMessage);
                if (hasChatPetImageAttachment(event.options.attachedContext ?? [])) {
                    chatPetService.unlockAchievement(ChatPetAchievementIds.ImageRequest);
                }
            })
        );
    }
}
