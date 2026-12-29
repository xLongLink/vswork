/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { IAction } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IFolderLocation } from '@vswork/platform/workspace/common/folderLocations.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { WindowTitle } from '../../../../../src/browser/parts/titlebar/windowTitle.js';
import { IAgentSessionsService } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import { IAgentTitleBarStatusService } from '../../../../../src/contrib/chat/browser/agentSessions/experiments/agentTitleBarStatusService.js';
import { AgentTitleBarStatusWidget } from '../../../../../src/contrib/chat/browser/agentSessions/experiments/agentTitleBarStatusWidget.js';
import { IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { IChatEntitlementService } from '../../../../../src/services/chat/common/chatEntitlementService.js';
import { IEditorGroupsService } from '../../../../../src/services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../../src/services/editor/common/editorService.js';
import { ISessionWorkspaceTitle } from '../../../../../src/services/sessions/browser/sessionWorkspaceTitle.js';

suite('AgentTitleBarStatusWidget', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    /** A service whose events never fire and whose methods do nothing, for the parts the widget does not use here. */
    function inert<T extends object>(overrides: Partial<Record<keyof T, unknown>> = {}): T {
        return new Proxy(overrides, {
            get: (target, key) => {
                if (Object.prototype.hasOwnProperty.call(target, key)) {
                    return (target as Record<PropertyKey, unknown>)[key];
                }
                if (typeof key === 'string' && key.startsWith('onDid')) {
                    return Event.None;
                }
                return () => undefined;
            }
        }) as T;
    }

    function renderWidget(
        location: { current: IFolderLocation | undefined },
        store: DisposableStore,
        mode: { sessionWorkspaceTitle: ISessionWorkspaceTitle | undefined } = { sessionWorkspaceTitle: undefined }
    ) {
        const instantiationService = store.add(new TestInstantiationService());
        const windowTitle = inert<WindowTitle>({
            workspaceName: 'repo-tasks',
            getCommandCenterLabel: () => 'repo-tasks',
            get folderLocationInfo() {
                return location.current;
            },
            get sessionWorkspaceTitle() {
                return mode.sessionWorkspaceTitle;
            },
            getTitleDecorations: () => ({ prefix: undefined, suffix: undefined }),
            isCustomTitleFormat: () => false,
            onDidChange: new Emitter<void>().event
        });

        instantiationService.stub(
            IAgentTitleBarStatusService,
            inert<IAgentTitleBarStatusService>({ mode: 'default', sessionInfo: undefined })
        );
        instantiationService.stub(IHoverService, inert<IHoverService>());
        instantiationService.stub(ICommandService, inert<ICommandService>());
        instantiationService.stub(IKeybindingService, inert<IKeybindingService>());
        instantiationService.stub(
            IAgentSessionsService,
            inert<IAgentSessionsService>({ model: inert({ sessions: [] }) })
        );
        instantiationService.stub(IWorkspaceContextService, inert<IWorkspaceContextService>());
        instantiationService.stub(
            IEditorGroupsService,
            inert<IEditorGroupsService>({ partOptions: { showTabs: 'multiple' } })
        );
        instantiationService.stub(IEditorService, inert<IEditorService>());
        instantiationService.stub(
            IMenuService,
            inert<IMenuService>({ createMenu: () => inert({ getActions: () => [] }) })
        );
        instantiationService.stub(IContextKeyService, inert<IContextKeyService>());
        instantiationService.stub(
            IStorageService,
            inert<IStorageService>({
                onDidChangeValue: () => Event.None,
                get: () => undefined,
                getBoolean: () => false,
                getNumber: () => 0
            })
        );
        instantiationService.stub(IConfigurationService, inert<IConfigurationService>({ getValue: () => undefined }));
        instantiationService.stub(IChatEntitlementService, inert<IChatEntitlementService>());
        instantiationService.stub(IChatWidgetService, inert<IChatWidgetService>());
        instantiationService.stub(ITelemetryService, inert<ITelemetryService>());

        const container = mainWindow.document.body.appendChild(mainWindow.document.createElement('div'));
        store.add({ dispose: () => container.remove() });
        const widget = store.add(
            instantiationService
                .invokeFunction((accessor) => accessor.get(IInstantiationService))
                .createInstance(AgentTitleBarStatusWidget, { id: 'test' } as IAction, windowTitle, undefined)
        );
        widget.render(container);
        return { container, widget };
    }

    test('the focusable button keeps its Quick Access name and adds the folder location while switched', () => {
        const location = { current: undefined as IFolderLocation | undefined };
        const { container, widget } = renderWidget(location, disposables.add(new DisposableStore()));
        const name = () => container.querySelector('.agent-status-input-area')?.getAttribute('aria-label');

        const atPrimary = name();
        location.current = { uri: URI.file('/wt-1'), label: 'wt-1', description: 'feature-x', icon: Codicon.folder };
        (widget as unknown as { _lastRenderState: undefined; _render(): void })._lastRenderState = undefined;
        (widget as unknown as { _render(): void })._render();
        const atAlternate = name();
        location.current = undefined;
        (widget as unknown as { _lastRenderState: undefined })._lastRenderState = undefined;
        (widget as unknown as { _render(): void })._render();

        assert.deepStrictEqual(
            { atPrimary, atAlternate, afterReturn: name() },
            {
                atPrimary: 'Open Quick Access',
                atAlternate: 'Open Quick Access, repo-tasks, Folder Location, wt-1',
                afterReturn: 'Open Quick Access'
            }
        );
    });

    test('a location that changes only its label is shown and named with the new label', () => {
        const location = {
            current: { uri: URI.file('/wt-1'), label: 'wt-1', description: 'feature-x', icon: Codicon.folder } as
                IFolderLocation | undefined
        };
        const { container, widget } = renderWidget(location, disposables.add(new DisposableStore()));
        const state = () => ({
            label: container.querySelector('.folder-location-label')?.textContent,
            name: container.querySelector('.agent-status-input-area')?.getAttribute('aria-label')
        });

        const before = state();
        location.current = { ...location.current!, label: 'wt-renamed' };
        (widget as unknown as { _render(): void })._render();

        assert.deepStrictEqual(
            [before, state()],
            [
                { label: 'wt-1', name: 'Open Quick Access, repo-tasks, Folder Location, wt-1' },
                { label: 'wt-renamed', name: 'Open Quick Access, repo-tasks, Folder Location, wt-renamed' }
            ]
        );
    });

    test('in an empty window in Agents mode, the label shows the session workspace title and the button is named with it', () => {
        const mode: { sessionWorkspaceTitle: ISessionWorkspaceTitle | undefined } = {
            sessionWorkspaceTitle: undefined
        };
        const { container, widget } = renderWidget(
            { current: undefined },
            disposables.add(new DisposableStore()),
            mode
        );
        const state = () => ({
            name: container.querySelector('.agent-status-input-area')?.getAttribute('aria-label'),
            label: container.querySelector('.agent-status-label')?.textContent,
            branch: !!container.querySelector('.agent-status-label .agent-sessions-titlebar-branch-icon')
        });

        const outside = state();
        mode.sessionWorkspaceTitle = {
            label: 'agent-host-protocol',
            icon: Codicon.repo,
            branch: 'agents/isolate-the-workspace'
        };
        (widget as unknown as { _render(): void })._render();
        const inside = state();
        mode.sessionWorkspaceTitle = undefined;
        (widget as unknown as { _render(): void })._render();

        assert.deepStrictEqual(
            { outside, inside, left: state() },
            {
                outside: { name: 'Open Quick Access', label: 'repo-tasks', branch: false },
                inside: {
                    name: 'Open Quick Access, agent-host-protocol, branch agents/isolate-the-workspace',
                    label: 'agent-host-protocol·agents/isolate-the-workspace',
                    branch: true
                },
                left: { name: 'Open Quick Access', label: 'repo-tasks', branch: false }
            }
        );
    });
});
