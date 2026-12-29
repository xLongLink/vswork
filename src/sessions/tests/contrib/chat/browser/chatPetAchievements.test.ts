/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter } from '@vswork/core/common/event.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    ChatPetAchievementId,
    ChatPetAchievementIds
} from '@vswork/workbench/contrib/chat/browser/chatPetAchievements.js';
import { IChatPetService } from '@vswork/workbench/contrib/chat/browser/chatPetService.js';
import {
    ISendRequestSentEvent,
    ISessionsManagementService
} from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';

import { SessionsChatPetAchievementContribution } from '../../../../src/contrib/chat/browser/chatPetAchievements.js';

suite('Sessions - Chat Pet Achievements', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('unlocks Agents window and request achievements from shared contribution', () => {
        const onDidSendRequest = disposables.add(new Emitter<ISendRequestSentEvent>());
        const attemptedUnlocks: ChatPetAchievementId[] = [];
        const sessionsManagementService = new (class extends mock<ISessionsManagementService>() {
            override readonly onDidSendRequest = onDidSendRequest.event;
        })();
        const chatPetService = new (class extends mock<IChatPetService>() {
            override unlockAchievement(id: ChatPetAchievementId): boolean {
                attemptedUnlocks.push(id);
                return false;
            }
        })();
        disposables.add(new SessionsChatPetAchievementContribution(sessionsManagementService, chatPetService));

        onDidSendRequest.fire({
            session: undefined!,
            chat: undefined!,
            isNewSession: true,
            isNewChat: true,
            options: { query: 'hello', attachedContext: [{ kind: 'image', id: 'image', name: 'image', value: '' }] }
        });

        assert.deepStrictEqual(attemptedUnlocks, [
            ChatPetAchievementIds.AgentsWindowOpened,
            ChatPetAchievementIds.FirstChatMessage,
            ChatPetAchievementIds.ImageRequest
        ]);
    });
});
