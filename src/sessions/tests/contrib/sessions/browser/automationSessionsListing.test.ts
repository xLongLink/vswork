/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import {
    IChatRequestAcceptedEvent,
    IChatService
} from '@vswork/workbench/contrib/chat/common/chatService/chatService.js';
import { ISessionsListModelService } from '@vswork/workbench/contrib/sessions/browser/sessionsListModelService.js';
import {
    AutomationSessionsListMode,
    SESSIONS_LIST_SHOW_AUTOMATION_SESSIONS_SETTING
} from '@vswork/workbench/contrib/sessions/common/sessionConfig.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { ISession } from '@vswork/workbench/services/sessions/common/session.js';

import { AutomationSessionsListingContribution } from '../../../../src/contrib/sessions/browser/automationSessionsListing.js';
import { createTestSession } from './sessionsListTestUtils.js';

suite('AutomationSessionsListingContribution', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    for (const mode of [
        AutomationSessionsListMode.Always,
        AutomationSessionsListMode.AfterReply,
        AutomationSessionsListMode.Never
    ]) {
        test(`shows an automation session once the user sends a message in it only when the setting is afterReply, and a session left out while its canvas is in the sidebar regardless (${mode})`, () => {
            const automation: ISession = {
                ...createTestSession('Automation').session,
                isAutomation: constObservable(true)
            };
            const regular = createTestSession('Regular').session;
            const scheduled: ISession = {
                ...createTestSession('Scheduled').session,
                isAutomation: constObservable(true),
                isScheduledChat: constObservable(true)
            };
            const accepted = disposables.add(new Emitter<IChatRequestAcceptedEvent>());
            const shown: string[] = [];
            const instantiationService = disposables.add(new TestInstantiationService());
            instantiationService.stub(
                IChatService,
                new (class extends mock<IChatService>() {
                    override readonly onDidAcceptRequest = accepted.event;
                })()
            );
            instantiationService.stub(
                ISessionsManagementService,
                new (class extends mock<ISessionsManagementService>() {
                    override getSessionForChatResource(resource: URI) {
                        const session = [automation, regular, scheduled].find(
                            (candidate) => candidate.mainChat.get().resource.toString() === resource.toString()
                        );
                        return session && { session, chat: session.mainChat.get() };
                    }
                })()
            );
            instantiationService.stub(
                ISessionsListModelService,
                new (class extends mock<ISessionsListModelService>() {
                    override showRepliedAutomationSession(session: ISession): void {
                        shown.push(`automation ${session.sessionId}`);
                    }
                    override showRepliedCanvasSession(session: ISession): void {
                        shown.push(`canvas ${session.sessionId}`);
                    }
                })()
            );
            instantiationService.stub(
                IConfigurationService,
                new TestConfigurationService({ [SESSIONS_LIST_SHOW_AUTOMATION_SESSIONS_SETTING]: mode })
            );
            disposables.add(instantiationService.createInstance(AutomationSessionsListingContribution));
            const accept = (chatSessionResource: URI) => accepted.fire({ chatSessionResource, isNewSession: false });

            accept(regular.mainChat.get().resource);
            accept(scheduled.mainChat.get().resource);
            accept(URI.parse('test-session://unknown'));
            const beforeAutomation = [...shown];
            accept(automation.mainChat.get().resource);
            accept(automation.mainChat.get().resource);

            assert.deepStrictEqual(
                { beforeAutomation, shown },
                {
                    beforeAutomation: ['canvas Regular'],
                    shown: [
                        'canvas Regular',
                        ...(mode === AutomationSessionsListMode.AfterReply
                            ? ['automation Automation', 'automation Automation']
                            : [])
                    ]
                }
            );
        });
    }
});
