/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $ } from '@vswork/core/browser/dom.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, derived, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mockObject, upcastDeepPartial, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { SubmenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextMenuService, IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IChatWindowService } from '@vswork/workbench/contrib/chatWindow/browser/chatWindow.js';
import {
    ISessionsProvidersChangeEvent,
    ISessionsProvidersService
} from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import {
    IAgentHostSessionsProvider,
    LOCAL_AGENT_HOST_PROVIDER_ID
} from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { IBrowserWorkbenchEnvironmentService } from '@vswork/workbench/services/environment/browser/environmentService.js';
import { IWorkbenchLayoutService } from '@vswork/workbench/services/layout/browser/layoutService.js';
import { ISessionHost } from '@vswork/workbench/services/sessions/browser/sessionHost.js';
import { IChat, ISessionWorkspace } from '@vswork/workbench/services/sessions/common/session.js';
import {
    ITestSessionsService,
    ITestSessionWithChat
} from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';
import { TestSessionWorkspacesService } from '@vswork/workbench/tests/contrib/sessions/browser/testSessionWorkspacesService.js';

import { AgentsWindowMenus } from '../../../../src/browser/agentsWindowMenus.js';
import { BlockedSessionsIndicatorModel } from '../../../../src/contrib/sessions/browser/blockedSessionsIndicatorModel.js';
import { SessionActionFeedback } from '../../../../src/contrib/sessions/browser/sessionActionFeedback.js';
import { SessionsTitleBarWidget } from '../../../../src/contrib/sessions/browser/sessionsTitleBarWidget.js';

suite('SessionsTitleBarWidget - Remote Host', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const remoteProvider = upcastPartial<IAgentHostSessionsProvider>({
        id: 'agenthost-remote',
        label: 'Remote machine',
        remoteAddress: 'remote.example:1234'
    });
    const localProvider = upcastPartial<IAgentHostSessionsProvider>({
        id: LOCAL_AGENT_HOST_PROVIDER_ID,
        label: 'Local'
    });

    function createSession(providerId: string, workspace?: ISessionWorkspace): ITestSessionWithChat {
        return upcastPartial<ITestSessionWithChat>({
            providerId,
            workspace: constObservable(workspace),
            activeChat: constObservable(upcastPartial<IChat>({ workspace: constObservable(workspace) })),
            isQuickChat: constObservable(!workspace)
        });
    }

    function createHarness(
        session: ITestSessionWithChat | undefined,
        sessionTitle?: string,
        remoteHost = remoteProvider
    ) {
        const activeSession = observableValue<ITestSessionWithChat | undefined>('activeSession', session);
        const providers = new Map([remoteHost, localProvider].map((provider) => [provider.id, provider]));
        const onDidChangeProviders = store.add(new Emitter<ISessionsProvidersChangeEvent>());
        const onDidChangeSessionTypes = store.add(new Emitter<void>());
        const providersService = mockObject<ISessionsProvidersService>()({
            _serviceBrand: undefined,
            onDidChangeProviders: onDidChangeProviders.event
        });
        providersService.getProvider.callsFake((id: string) => providers.get(id));
        const hoverService = mockObject<IHoverService>()({ _serviceBrand: undefined });
        hoverService.setupDelayedHover.returns(Disposable.None);
        let lastHover: Parameters<IHoverService['setupManagedHover']> | undefined;
        hoverService.setupManagedHover.callsFake((...args: Parameters<IHoverService['setupManagedHover']>) => {
            lastHover = args;
            return { ...Disposable.None, show: () => {}, hide: () => {}, update: () => {} };
        });
        const feedback = store.add(new SessionActionFeedback());
        const action = new SubmenuItemAction(
            { submenu: AgentsWindowMenus.TitleBarSessionTitle, title: 'Show Sessions' },
            undefined,
            []
        );
        const widget = store.add(
            new SessionsTitleBarWidget(
                action,
                undefined,
                feedback,
                upcastPartial<BlockedSessionsIndicatorModel>({
                    onDidRequestBlink: Event.None,
                    blockedSessions: constObservable([]),
                    unacknowledgedBlockedSessions: constObservable([]),
                    reminderSessions: constObservable([]),
                    attentionSessionCount: constObservable(0),
                    requiresInputKind: constObservable(undefined)
                }),
                upcastPartial<ISessionsManagementService>({
                    onDidChangeSessions: Event.None,
                    onDidChangeSessionTypes: onDidChangeSessionTypes.event
                }),
                upcastPartial<ITestSessionsService>({
                    activeSession,
                    getRecentlyOpenedSessions: () => ({ recent: [], other: [] })
                }),
                upcastPartial<ISessionHost>({
                    session: activeSession,
                    chat: derived((reader) => activeSession.read(reader)?.activeChat.read(reader))
                }),
                providersService,
                upcastPartial<ICommandService>({}),
                upcastPartial<IContextViewService>({}),
                upcastPartial<IWorkbenchLayoutService>({}),
                upcastPartial<IInstantiationService>({}),
                new MockContextKeyService(),
                upcastPartial<IQuickInputService>({ onShow: Event.None }),
                hoverService,
                upcastPartial<IBrowserWorkbenchEnvironmentService>({ sessionTitle }),
                upcastPartial<IChatWindowService>({}),
                upcastPartial<IAccessibilityService>({ isMotionReduced: () => false }),
                upcastPartial<IContextMenuService>({
                    onDidShowContextMenu: Event.None,
                    onDidHideContextMenu: Event.None
                }),
                new TestSessionWorkspacesService([], false)
            )
        );
        const container = $('div');
        widget.render(container);
        return {
            activeSession,
            container,
            providers,
            onDidChangeProviders,
            onDidChangeSessionTypes,
            presentation: (truncated = true) => {
                const target = lastHover?.[1];
                if (target && container.contains(target)) {
                    Object.defineProperties(target, {
                        clientWidth: { configurable: true, value: 100 },
                        scrollWidth: { configurable: true, value: truncated ? 150 : 100 }
                    });
                }
                const hoverContent = target && container.contains(target) ? lastHover?.[2] : undefined;
                return {
                    text: container.textContent,
                    ariaLabel: container.getAttribute('aria-label'),
                    hover: typeof hoverContent === 'function' ? hoverContent() : hoverContent
                };
            }
        };
    }

    test('shows the remote host name for a workspace-less chat', () => {
        const harness = createHarness(createSession(remoteProvider.id));
        assert.deepStrictEqual(
            { truncated: harness.presentation(), visible: harness.presentation(false) },
            {
                truncated: {
                    text: 'No workspace [Remote machine]',
                    ariaLabel: 'Show Sessions: No workspace [Remote machine]',
                    hover: 'No workspace [Remote machine]'
                },
                visible: {
                    text: 'No workspace [Remote machine]',
                    ariaLabel: 'Show Sessions: No workspace [Remote machine]',
                    hover: undefined
                }
            }
        );
    });

    test('updates the host name when switching between remote and local chats', () => {
        const harness = createHarness(createSession(remoteProvider.id));
        const otherProvider = upcastPartial<IAgentHostSessionsProvider>({
            id: 'agenthost-other',
            label: 'Other machine',
            remoteAddress: 'other.example:1234'
        });
        harness.providers.set(otherProvider.id, otherProvider);
        harness.activeSession.set(createSession(otherProvider.id), undefined);
        const remote = harness.presentation();
        harness.activeSession.set(createSession(localProvider.id), undefined);
        const local = harness.presentation();
        harness.activeSession.set(undefined, undefined);

        assert.deepStrictEqual(
            { remote, local, empty: harness.presentation() },
            {
                remote: {
                    text: 'No workspace [Other machine]',
                    ariaLabel: 'Show Sessions: No workspace [Other machine]',
                    hover: 'No workspace [Other machine]'
                },
                local: { text: 'No workspace', ariaLabel: 'Show Sessions: No workspace', hover: 'No workspace' },
                empty: { text: '', ariaLabel: 'Show Sessions', hover: undefined }
            }
        );
    });

    test('updates the host name when a provider is replaced', () => {
        const harness = createHarness(createSession(remoteProvider.id));
        const renamedProvider = upcastPartial<IAgentHostSessionsProvider>({
            ...remoteProvider,
            label: 'Renamed machine'
        });
        harness.providers.set(renamedProvider.id, renamedProvider);
        harness.onDidChangeProviders.fire({ added: [renamedProvider], removed: [remoteProvider] });

        assert.deepStrictEqual(harness.presentation(), {
            text: 'No workspace [Renamed machine]',
            ariaLabel: 'Show Sessions: No workspace [Renamed machine]',
            hover: 'No workspace [Renamed machine]'
        });
    });

    test('updates the host name when the same provider is renamed', () => {
        let label = 'Remote machine';
        const provider = upcastPartial<IAgentHostSessionsProvider>({
            ...remoteProvider,
            get label() {
                return label;
            }
        });
        const harness = createHarness(createSession(provider.id), undefined, provider);
        const before = harness.presentation();
        label = 'Renamed machine';
        harness.onDidChangeSessionTypes.fire();

        assert.deepStrictEqual(
            { before, after: harness.presentation(), sameProvider: harness.providers.get(provider.id) === provider },
            {
                before: {
                    text: 'No workspace [Remote machine]',
                    ariaLabel: 'Show Sessions: No workspace [Remote machine]',
                    hover: 'No workspace [Remote machine]'
                },
                after: {
                    text: 'No workspace [Renamed machine]',
                    ariaLabel: 'Show Sessions: No workspace [Renamed machine]',
                    hover: 'No workspace [Renamed machine]'
                },
                sameProvider: true
            }
        );
    });

    test('preserves workspace and branch context for remote workspace sessions', () => {
        const harness = createHarness(
            createSession(
                remoteProvider.id,
                upcastDeepPartial<ISessionWorkspace>({
                    label: 'Project [Remote machine]',
                    folders: [
                        {
                            workingDirectory: URI.file('Q:\\project'),
                            gitRepository: { branchName: 'main', workTreeUri: URI.file('Q:\\project') }
                        }
                    ]
                })
            )
        );
        assert.deepStrictEqual(
            {
                workspace: harness.container.querySelector('.agent-sessions-titlebar-workspace')?.textContent,
                branch: harness.container.querySelector('.agent-sessions-titlebar-branch')?.textContent,
                ariaLabel: harness.container.getAttribute('aria-label')
            },
            {
                workspace: 'Project [Remote machine]',
                branch: 'main',
                ariaLabel: 'Show Sessions: Project [Remote machine], branch main'
            }
        );
    });

    test('preserves an explicit window title for remote workspace-less chats', () => {
        const harness = createHarness(createSession(remoteProvider.id), 'Custom title');
        assert.deepStrictEqual(harness.presentation(), {
            text: 'Custom title',
            ariaLabel: 'Show Sessions: Custom title',
            hover: 'Custom title'
        });
    });
});
