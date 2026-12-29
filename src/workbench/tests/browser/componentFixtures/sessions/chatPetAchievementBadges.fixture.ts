/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as DOM from '@vswork/core/browser/dom.js';
import { SessionsChatPetAchievementBadges } from '@vswork/sessions/contrib/accountMenu/browser/chatPetAchievementBadges.js';

import {
    ChatPetAchievementIds,
    chatPetAchievements
} from '../../../../src/contrib/chat/browser/chatPetAchievements.js';
import { IChatPetService } from '../../../../src/contrib/chat/browser/chatPetService.js';
import {
    configureChatPetFixtureFileRoot,
    FixtureChatPetService,
    IChatPetFixtureOptions,
    waitForChatPetAchievementPreviews
} from '../chat/chatPetFixtureUtils.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup
} from '../fixtureUtils.js';

async function renderAchievementBadges(
    context: ComponentFixtureContext,
    options: IChatPetFixtureOptions
): Promise<void> {
    context.container.classList.add('agent-sessions-workbench');
    context.container.style.width = '400px';
    configureChatPetFixtureFileRoot(context.disposableStore);

    const chatPetService = context.disposableStore.add(new FixtureChatPetService(options));
    const instantiationService = createEditorServices(context.disposableStore, {
        colorTheme: context.theme,
        additionalServices: (registry) => {
            registry.defineInstance(IChatPetService, chatPetService);
        }
    });
    const panel = DOM.append(context.container, DOM.$('.sessions-account-titlebar-panel'));
    panel.style.width = '400px';
    const widget = context.disposableStore.add(
        instantiationService.createInstance(SessionsChatPetAchievementBadges, panel, () => {})
    );
    if (widget.element.classList.contains('hidden') !== !options.enabled) {
        throw new Error('Pet achievement badges fixture visibility did not match pet enablement.');
    }
    await waitForChatPetAchievementPreviews(context.container, chatPetAchievements.length);
}

export default defineThemedFixtureGroup(
    { path: 'sessions/accountMenu/petAchievementBadges/' },
    {
        NoBadges: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) => renderAchievementBadges(context, { enabled: true })
        }),
        Partial: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderAchievementBadges(context, {
                    enabled: true,
                    unlockedAchievements: [
                        ChatPetAchievementIds.RequestRevision,
                        ChatPetAchievementIds.IntegratedBrowserShared,
                        ChatPetAchievementIds.McpServerPresent
                    ]
                })
        }),
        AllBadges: defineComponentFixture({
            labels: { kind: 'screenshot', blocksCi: true },
            render: (context) =>
                renderAchievementBadges(context, {
                    enabled: true,
                    unlockedAchievements: chatPetAchievements.map((achievement) => achievement.id),
                    variant: 'insiders'
                })
        })
    }
);
