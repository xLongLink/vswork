/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { autorun } from '@vswork/core/common/observable.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ActiveChatSessionService } from '../../../../../src/contrib/chat/browser/activeChatSessionService.js';
import { IAgentHostCustomizationService } from '../../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { SessionType } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import {
    CustomizationHarnessServiceBase,
    ICustomizationHarnessService
} from '../../../../../src/contrib/chat/common/customizationHarnessService.js';
import { Target } from '../../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import { MockPromptsService } from '../../common/promptSyntax/service/mockPromptsService.js';

suite('CustomizationHarnessService', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('observes changes within one widget and clears the session identity for an unbound composer or removed widget', () => {
        const changed = disposables.add(new Emitter<void>());
        const removed = disposables.add(new Emitter<IChatWidget>());
        let resource = URI.parse('agent-host-copilotcli:/first');
        let pending: IChatWidget['input']['pendingDelegationTarget'] = undefined;
        const input = upcastPartial<IChatWidget['input']>({
            get pendingDelegationTarget() {
                return pending;
            }
        });
        const widget = upcastPartial<IChatWidget>({
            input,
            get viewModel() {
                return upcastPartial<NonNullable<IChatWidget['viewModel']>>({ sessionResource: resource });
            }
        });
        let focused: IChatWidget | undefined = widget;
        const service = disposables.add(
            new ActiveChatSessionService(
                upcastPartial<IChatWidgetService>({
                    onDidChangeFocusedSession: changed.event,
                    onDidRemoveWidget: removed.event,
                    get lastFocusedWidget() {
                        return focused;
                    }
                }),
                upcastPartial<IWorkspaceContextService>({
                    onDidChangeWorkspaceFolders: Event.None,
                    getWorkspace: () => testWorkspace(URI.file('/project'))
                }),
                upcastPartial<IAgentHostCustomizationService>({
                    onDidChangeCustomizations: Event.None,
                    getClientWorkingDirectoryUris: () => []
                })
            )
        );
        const states: { resource: string | undefined; sessionType: string | undefined }[] = [];
        disposables.add(
            autorun((reader) => {
                const context = service.activeContext.read(reader);
                states.push({ resource: context?.sessionResource?.toString(), sessionType: context?.sessionType });
            })
        );
        resource = URI.parse('agent-host-claude:/second');
        changed.fire();
        pending = 'agent-host-copilotcli';
        changed.fire();
        focused = undefined;
        removed.fire(widget);
        assert.deepStrictEqual(states, [
            { resource: 'agent-host-copilotcli:/first', sessionType: 'agent-host-copilotcli' },
            { resource: 'agent-host-claude:/second', sessionType: 'agent-host-claude' },
            { resource: undefined, sessionType: 'agent-host-copilotcli' },
            { resource: undefined, sessionType: undefined }
        ]);
    });

    test('tracks the focused chat session harness', () => {
        const focusedSessionChanged = disposables.add(new Emitter<void>());
        let sessionResource = URI.parse('vscode-chat-session://local/session');
        const widget = new (class extends mock<IChatWidget>() {
            override readonly input = upcastPartial<IChatWidget['input']>({});
            override get viewModel(): IChatWidget['viewModel'] {
                return new (class extends mock<NonNullable<IChatWidget['viewModel']>>() {
                    override readonly sessionResource = sessionResource;
                })();
            }
        })();
        const widgetService = new (class extends mock<IChatWidgetService>() {
            override readonly onDidChangeFocusedSession = focusedSessionChanged.event;
            override readonly onDidRemoveWidget = Event.None;
            override get lastFocusedWidget(): IChatWidget {
                return widget;
            }
            override getWidgetBySessionResource(): IChatWidget | undefined {
                return undefined;
            }
        })();
        const activeChatSessionService = disposables.add(
            new ActiveChatSessionService(
                widgetService,
                upcastPartial<IWorkspaceContextService>({
                    onDidChangeWorkspaceFolders: Event.None,
                    getWorkspace: () => testWorkspace()
                }),
                upcastPartial<IAgentHostCustomizationService>({
                    onDidChangeCustomizations: Event.None,
                    getClientWorkingDirectoryUris: () => []
                })
            )
        );
        const service: ICustomizationHarnessService = disposables.add(
            new CustomizationHarnessServiceBase(
                [],
                SessionType.Local,
                new MockPromptsService(),
                activeChatSessionService.activeContext
            )
        );
        disposables.add(
            service.registerExternalHarness({
                id: 'agent-host-copilotcli',
                label: 'Copilot',
                icon: ThemeIcon.fromId('copilot'),
                customAgentTarget: Target.GitHubCopilot
            })
        );
        sessionResource = URI.parse('agent-host-copilotcli:/untitled-2');
        focusedSessionChanged.fire();
        const beforeRebind = activeChatSessionService.activeContext.get()?.sessionResource?.toString();
        sessionResource = URI.parse('agent-host-copilotcli:/session');
        focusedSessionChanged.fire();

        assert.deepStrictEqual(
            {
                beforeRebind,
                activeHarness: service.activeHarness.get(),
                activeSessionResource: service.activeSessionResource.get().toString(),
                resolvedSessionResource: service.getSessionResourceForHarness('agent-host-copilotcli').toString(),
                activeTarget: service.getActiveDescriptor().customAgentTarget
            },
            {
                beforeRebind: 'agent-host-copilotcli:/untitled-2',
                activeHarness: 'agent-host-copilotcli',
                activeSessionResource: 'agent-host-copilotcli:/session',
                resolvedSessionResource: 'agent-host-copilotcli:/session',
                activeTarget: Target.GitHubCopilot
            }
        );
    });
});
