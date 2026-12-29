/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IAgentSession } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsModel.js';
import {
    ISessionOpenerParticipant,
    openSession,
    openSessionByResource,
    sessionOpenerRegistry
} from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsOpener.js';
import { IAgentSessionsService } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import { ChatViewPaneTarget, IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { IChatSessionsService } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import { ChatConfiguration, ChatViewSessionsOpenChatIn } from '../../../../../src/contrib/chat/common/constants.js';
import { ACTIVE_GROUP, SIDE_GROUP } from '../../../../../src/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../../../src/services/environment/common/environmentService.js';

suite('AgentSessionsOpener', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    /** The opener consults the agent host to redirect legacy Copilot CLI resources. */
    test('lets a participant handle a resource before legacy session lookup', async () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(ILogService, new NullLogService());
        const resource = URI.parse('test-session://provider/session');
        let handledResource: URI | undefined;
        const participant: ISessionOpenerParticipant = {
            handleOpenSession: () => Promise.resolve(false),
            handleOpenSessionResource: (_accessor, candidate) =>
                asPromise(() => {
                    handledResource = candidate;
                    return true;
                })
        };
        const registration = sessionOpenerRegistry.registerParticipant(participant);

        try {
            await instantiationService.invokeFunction(openSessionByResource, resource);
        } finally {
            registration.dispose();
        }

        assert.strictEqual(handledResource, resource);
    });

    test('falls back to the legacy session opener when no participant handles the resource', async () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(ILogService, new NullLogService());
        const resource = URI.parse('test-session://provider/session');
        const session = upcastPartial<IAgentSession>({ resource });
        let resolvedResource: URI | undefined;
        instantiationService.stub(
            IAgentSessionsService,
            upcastPartial<IAgentSessionsService>({
                getSession: (candidate) => {
                    resolvedResource = candidate;
                    return session;
                }
            })
        );
        let handledSession: IAgentSession | undefined;
        const participant: ISessionOpenerParticipant = {
            handleOpenSession: (_accessor, candidate) =>
                asPromise(() => {
                    handledSession = candidate;
                    return true;
                })
        };
        const registration = sessionOpenerRegistry.registerParticipant(participant);

        try {
            await instantiationService.invokeFunction(openSessionByResource, resource);
        } finally {
            registration.dispose();
        }

        assert.deepStrictEqual(
            { resolvedResource, handledSession },
            { resolvedResource: resource, handledSession: session }
        );
    });

    test('a list click opens the session in an editor when chat.viewSessions.openChatIn is editorArea, like a file: in the active group, or to the side with a modifier', async () => {
        const resource = URI.parse('test-session://provider/session');
        const session = upcastPartial<IAgentSession>({
            resource,
            providerType: 'test-session',
            label: 'Session',
            setRead: () => {}
        });
        const open = async (openInEditor: boolean, existing: 'none' | 'chatView' | 'editor', sideBySide = false) => {
            const instantiationService = disposables.add(new TestInstantiationService());
            instantiationService.stub(ILogService, new NullLogService());
            instantiationService.stub(
                IConfigurationService,
                new TestConfigurationService({
                    [ChatConfiguration.ChatViewSessionsOpenChatIn]: openInEditor
                        ? ChatViewSessionsOpenChatIn.EditorArea
                        : ChatViewSessionsOpenChatIn.ChatPanel
                })
            );
            instantiationService.stub(
                IWorkbenchEnvironmentService,
                upcastPartial<IWorkbenchEnvironmentService>({ isSessionsWindow: false })
            );
            instantiationService.stub(
                INotificationService,
                upcastPartial<INotificationService>({ error: () => undefined })
            );
            instantiationService.stub(
                IChatSessionsService,
                upcastPartial<IChatSessionsService>({
                    activateChatSessionItemProvider: () => Promise.resolve(undefined),
                    canResolveChatSession: () => Promise.resolve(true)
                })
            );
            let opened: { target: unknown; revealIfOpened: boolean | undefined } | undefined;
            instantiationService.stub(
                IChatWidgetService,
                upcastPartial<IChatWidgetService>({
                    getWidgetBySessionResource: () =>
                        existing === 'none'
                            ? undefined
                            : upcastPartial<IChatWidget>({
                                  viewContext:
                                      existing === 'chatView' ? { viewId: 'workbench.panel.chat.view.copilot' } : {}
                              }),
                    openSession: (_resource, target, options) =>
                        asPromise(() => {
                            opened = { target, revealIfOpened: options?.revealIfOpened };
                            return undefined;
                        })
                })
            );
            await instantiationService.invokeFunction(openSession, session, sideBySide ? { sideBySide } : undefined);
            return opened;
        };

        assert.deepStrictEqual(
            {
                chatView: await open(false, 'none'),
                modifierWithoutSetting: await open(false, 'none', true),
                // No widget: the session is not open, or only as an inactive tab; the editor service looks for that tab.
                noWidget: await open(true, 'none'),
                movedFromChatView: await open(true, 'chatView'),
                revealedEditor: await open(true, 'editor'),
                toTheSide: await open(true, 'editor', true)
            },
            {
                chatView: { target: ChatViewPaneTarget, revealIfOpened: true },
                modifierWithoutSetting: { target: ACTIVE_GROUP, revealIfOpened: true },
                noWidget: { target: ACTIVE_GROUP, revealIfOpened: true },
                movedFromChatView: { target: ACTIVE_GROUP, revealIfOpened: false },
                revealedEditor: { target: ACTIVE_GROUP, revealIfOpened: true },
                toTheSide: { target: SIDE_GROUP, revealIfOpened: false }
            }
        );
    });

    test('a list click opens the session in the editor area when chat.viewSessions.openChatIn is editorArea, and reveals a tab that is open, also in a remote window, but not in the Agents window', async () => {
        const resource = URI.parse('test-session://provider/session');
        const session = upcastPartial<IAgentSession>({
            resource,
            providerType: 'test-session',
            label: 'Session',
            setRead: () => {}
        });
        const open = async (
            openChatIn: string,
            window: 'local' | 'remote' | 'sessions' = 'local',
            existing: 'none' | 'editor' = 'none'
        ) => {
            const instantiationService = disposables.add(new TestInstantiationService());
            instantiationService.stub(ILogService, new NullLogService());
            instantiationService.stub(
                IConfigurationService,
                new TestConfigurationService({ [ChatConfiguration.ChatViewSessionsOpenChatIn]: openChatIn })
            );
            instantiationService.stub(
                IWorkbenchEnvironmentService,
                upcastPartial<IWorkbenchEnvironmentService>({
                    remoteAuthority: window === 'remote' ? 'ssh-remote+host' : undefined,
                    isSessionsWindow: window === 'sessions'
                })
            );
            instantiationService.stub(
                INotificationService,
                upcastPartial<INotificationService>({ error: () => undefined })
            );
            instantiationService.stub(
                IChatSessionsService,
                upcastPartial<IChatSessionsService>({
                    activateChatSessionItemProvider: () => Promise.resolve(undefined),
                    canResolveChatSession: () => Promise.resolve(true)
                })
            );
            let opened: { target: unknown; revealIfOpened: boolean | undefined } | undefined;
            instantiationService.stub(
                IChatWidgetService,
                upcastPartial<IChatWidgetService>({
                    getWidgetBySessionResource: () =>
                        existing === 'none' ? undefined : upcastPartial<IChatWidget>({ viewContext: {} }),
                    openSession: (_resource, target, options) =>
                        asPromise(() => {
                            opened = { target, revealIfOpened: options?.revealIfOpened };
                            return undefined;
                        })
                })
            );
            await instantiationService.invokeFunction(openSession, session, undefined);
            return opened;
        };

        assert.deepStrictEqual(
            {
                chatPanel: await open('chatPanel'),
                chatArea: await open('chatArea'),
                editorArea: await open('editorArea'),
                revealed: await open('editorArea', 'local', 'editor'),
                remote: await open('editorArea', 'remote'),
                sessionsWindow: await open('editorArea', 'sessions')
            },
            {
                chatPanel: { target: ChatViewPaneTarget, revealIfOpened: true },
                chatArea: { target: ChatViewPaneTarget, revealIfOpened: true },
                editorArea: { target: ACTIVE_GROUP, revealIfOpened: true },
                revealed: { target: ACTIVE_GROUP, revealIfOpened: true },
                remote: { target: ACTIVE_GROUP, revealIfOpened: true },
                sessionsWindow: { target: ChatViewPaneTarget, revealIfOpened: true }
            }
        );
    });
});
