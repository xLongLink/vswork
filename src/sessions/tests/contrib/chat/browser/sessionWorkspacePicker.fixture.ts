/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ActionWidgetService, IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@vswork/platform/contextview/browser/contextViewService.js';
import { IDialogService, IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService, IFileStatWithPartialMetadata } from '@vswork/platform/files/common/files.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IWorkspacesService } from '@vswork/platform/workspaces/common/workspaces.js';
import { WorkspacePicker } from '@vswork/workbench/contrib/sessions/browser/chat/sessionWorkspacePicker.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import {
    IRecentWorkspace,
    ISessionsRecentWorkspacesService
} from '@vswork/workbench/contrib/sessions/browser/sessionsRecentWorkspacesService.js';
import { IAgentHostFilterService } from '@vswork/workbench/contrib/sessions/common/agentHostFilter.js';
import { SESSIONS_WORKSPACES_ENABLED_SETTING } from '@vswork/workbench/contrib/sessions/common/sessionConfig.js';
import { ISessionsProvider } from '@vswork/workbench/contrib/sessions/common/sessionsProvider.js';
import {
    ISessionWorkspace,
    SESSION_WORKSPACE_GROUP_LOCAL
} from '@vswork/workbench/services/sessions/common/session.js';
import {
    IRecentSessionWorkspace,
    ISessionWorkspacesService,
    IWorkspaceRecency
} from '@vswork/workbench/services/sessions/common/sessionWorkspaces.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';
import { TestSessionWorkspacesService } from '@vswork/workbench/tests/contrib/sessions/browser/testSessionWorkspacesService.js';
import '@vswork/workbench/contrib/sessions/browser/chat/media/chatWidget.css';
import '@vswork/workbench/contrib/sessions/browser/chat/media/chatInput.css';
import '../../../../src/browser/media/style.css';

const VSCODE = URI.file('/Users/me/code/vscode');
const DOCS = URI.file('/Users/me/code/vscode-docs');
const COPILOT = URI.file('/Users/me/code/copilot');
const WEBSITE = URI.file('/Users/me/code/website');

const SESSION_WORKSPACES: readonly IRecentSessionWorkspace[] = [
    {
        uri: URI.file('/Users/me/workspaces/product.code-workspace'),
        name: 'Product',
        folders: [VSCODE, DOCS, COPILOT],
        owned: true,
        icon: 'rocket'
    },
    {
        uri: URI.file('/Users/me/workspaces/archive.code-workspace'),
        name: 'Archive',
        folders: [WEBSITE],
        owned: true,
        missing: true
    }
];

/** A workspace on a remote, which an editor window on this computer can't open. */
const REMOTE_WORKSPACE: IRecentSessionWorkspace = {
    uri: URI.from({
        scheme: 'vscode-remote',
        authority: 'ssh-remote+devbox',
        path: '/home/me/workspaces/server.code-workspace'
    }),
    name: 'Server',
    folders: [URI.from({ scheme: 'vscode-remote', authority: 'ssh-remote+devbox', path: '/home/me/code/server' })],
    owned: false
};

class FixtureWorkspacePicker extends WorkspacePicker {
    pickSessionWorkspace(): Promise<boolean> {
        const item = this._buildItems().find((candidate) => candidate.item?.sessionWorkspaceUri)?.item;
        return item ? this._dispatchPickerItem(item) : Promise.resolve(false);
    }
}

function createFolderWorkspace(folder: URI): ISessionWorkspace {
    const name = folder.path.substring(folder.path.lastIndexOf('/') + 1);
    return {
        uri: folder,
        label: name,
        icon: Codicon.folder,
        group: SESSION_WORKSPACE_GROUP_LOCAL,
        requiresWorkspaceTrust: false,
        isVirtualWorkspace: false,
        folders: [{ root: folder, workingDirectory: folder, name, description: undefined, gitRepository: undefined }]
    };
}

async function renderPicker(
    context: ComponentFixtureContext,
    pick: boolean,
    open: boolean,
    focus?: 'workspaceRow' | 'missingRow' | 'missingRowAction',
    workspaces: readonly IRecentSessionWorkspace[] = SESSION_WORKSPACES
): Promise<void> {
    const { container, disposableStore, theme } = context;
    container.classList.add('monaco-workbench', 'agent-sessions-workbench');
    container.style.position = 'relative';
    container.style.width = '480px';
    container.style.height = '320px';
    container.style.padding = 'var(--vscode-spacing-size80)';
    container.style.backgroundColor = 'var(--vscode-editor-background)';

    const provider = new (class extends mock<ISessionsProvider>() {
        override readonly id = 'local-agent-host';
        override readonly label = 'Local';
        override readonly sessionTypes = [];
        override readonly onDidChangeSessionTypes = Event.None;
        override readonly browseActions = [];
        override readonly supportsLocalWorkspaces = true;
        override resolveWorkspace(folder: URI) {
            return createFolderWorkspace(folder);
        }
    })();
    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: registerWorkbenchServices
    });
    instantiationService.set(
        IConfigurationService,
        new TestConfigurationService({ [SESSIONS_WORKSPACES_ENABLED_SETTING]: true })
    );
    instantiationService.set(
        IProductService,
        new (class extends mock<IProductService>() {
            override readonly quality = 'insider';
        })()
    );
    instantiationService.set(
        ISessionsProvidersService,
        new (class extends mock<ISessionsProvidersService>() {
            override readonly onDidChangeProviders = Event.None;
            override getProviders() {
                return [provider];
            }
            override getProvider<T extends ISessionsProvider>(id: string): T | undefined {
                return (id === provider.id ? provider : undefined) as T | undefined;
            }
        })()
    );
    instantiationService.set(
        ISessionsRecentWorkspacesService,
        new (class extends mock<ISessionsRecentWorkspacesService>() {
            override readonly onDidChangeRecentWorkspaces = Event.None;
            override readonly historyLoadState = constObservable('loaded' as const);
            // Used before the workspaces
            override getRecentWorkspaces(): IRecentWorkspace[] {
                return [WEBSITE, DOCS].map((folder, index) => ({
                    workspace: createFolderWorkspace(folder),
                    providerId: provider.id,
                    checked: false,
                    source: 'agents' as const,
                    lastUsed: 2 - index
                }));
            }
            override getWorkspaceCatalog(): IRecentWorkspace[] {
                return this.getRecentWorkspaces();
            }
            override addRecentWorkspace(): void {}
            override watchWorkspaceFile(): IDisposable {
                return Disposable.None;
            }
            override removeRecentWorkspace(): void {}
            override clearCheckedWorkspace(): void {}
            override isNoWorkspaceChecked(): boolean {
                return false;
            }
            override checkNoWorkspace(): void {}
        })()
    );
    instantiationService.set(
        ISessionWorkspacesService,
        new TestSessionWorkspacesService(workspaces, true, {
            recencies: new ResourceMap<IWorkspaceRecency>(
                workspaces.map((workspace, index): [URI, IWorkspaceRecency] => [
                    workspace.uri,
                    { lastUsed: 10 - index }
                ])
            )
        })
    );
    instantiationService.stub(IUriIdentityService, { extUri });
    instantiationService.stub(IFileDialogService, {});
    instantiationService.stub(IFileService, {
        onDidFilesChange: Event.None,
        onDidChangeFileSystemProviderRegistrations: Event.None,
        hasProvider: () => true,
        exists: () => Promise.resolve(true),
        stat: () => asPromise(() => upcastPartial<IFileStatWithPartialMetadata>({ isDirectory: true }))
    });
    instantiationService.stub(IDialogService, {});
    instantiationService.stub(IProgressService, {});
    instantiationService.stub(IWorkspacesService, {
        getRecentlyOpened: () => Promise.resolve({ workspaces: [], files: [] }),
        onDidChangeRecentlyOpened: Event.None
    });
    instantiationService.stub(IAgentHostFilterService, {
        isDiscovering: false,
        rediscover: () => Promise.resolve(true)
    });
    instantiationService.set(
        ILayoutService,
        new (class extends mock<ILayoutService>() {
            override readonly mainContainer = container;
            override readonly activeContainer = container;
            override readonly onDidLayoutContainer = Event.None;
            override getContainer() {
                return container;
            }
        })()
    );
    instantiationService.set(
        IContextViewService,
        disposableStore.add(instantiationService.createInstance(ContextViewService))
    );
    const actionWidgetService = disposableStore.add(instantiationService.createInstance(ActionWidgetService));
    instantiationService.set(IActionWidgetService, actionWidgetService);

    const picker = disposableStore.add(
        instantiationService.createInstance(FixtureWorkspacePicker, { restoreFromSessions: false })
    );
    const host = dom.append(container, dom.$('.new-chat-widget-container.default-new-session.revealed'));
    host.style.width = 'max-content';
    host.style.height = 'auto';
    picker.renderCategoryTriggers(dom.append(host, dom.$('.sessions-chat-toolbar')), [
        {
            label: 'Workspace',
            ariaLabel: 'Choose a workspace for the new session',
            icon: Codicon.folder,
            reflectsWorkspace: true,
            attachesContext: false
        }
    ]);
    if (pick && !(await picker.pickSessionWorkspace())) {
        throw new Error('The picker refused the Product workspace');
    }
    if (open) {
        picker.showPicker();
    }
    if (focus) {
        const targetWindow = dom.getWindow(container);
        // As a user who reads the opened picker first: after its rows settle, which refreshes them
        await new Promise<void>((resolve) => {
            setTimeout(resolve, 300);
        });
        // As Up Arrow moves from the selected recent folder to the last workspace above it, the missing one
        actionWidgetService.focusPrevious();
        if (focus === 'workspaceRow') {
            // And once more to the Product workspace above it
            actionWidgetService.focusPrevious();
        }
        if (focus === 'missingRowAction') {
            await new Promise<void>((resolve) => {
                targetWindow.requestAnimationFrame(() => resolve());
            });
            const list = targetWindow.document.querySelector<HTMLElement>('.action-widget .monaco-list');
            list?.focus();
            list?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
            // Synthetic focus draws no focus ring, so make sure Tab reached the action
            if (targetWindow.document.activeElement?.getAttribute('aria-label') !== 'Edit Workspace') {
                throw new Error('Tab from the missing workspace row did not focus its Edit Workspace action');
            }
        }
    }
}

export default defineThemedFixtureGroup(
    { path: 'sessions/chat/' },
    {
        WorkspacesGroup: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'The open workspace picker lists the workspaces with the recent folders, most recently used first, without a header. The Product (Workspace) row shows a rocket icon with its folder names vscode, vscode-docs and copilot, and the Archive (Workspace) row shows a warning icon with Workspace file missing, followed by the recent folders website and vscode-docs.'
            ],
            render: (context) => renderPicker(context, false, true)
        }),
        WorkspaceChip: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'After picking the Product workspace, the workspace pill shows a rocket icon and the name Product.'
            ],
            render: (context) => renderPicker(context, true, false)
        }),
        WorkspaceFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'With the keyboard, the Product (Workspace) row is focused, showing its Open in Editor Window (window icon), Edit Workspace (gear) and Remove Workspace buttons.'
            ],
            virtualTime: { enabled: false },
            render: (context) => renderPicker(context, false, true, 'workspaceRow')
        }),
        MissingWorkspaceFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'With the keyboard, the Archive (Workspace) row with a warning icon and Workspace file missing is focused, showing its edit and remove buttons.'
            ],
            virtualTime: { enabled: false },
            render: (context) => renderPicker(context, false, true, 'missingRow')
        }),
        MissingWorkspaceActionFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'After Tab from the focused Archive row, its Edit Workspace button has keyboard focus (the fixture fails otherwise); the gear and remove buttons stay shown.'
            ],
            virtualTime: { enabled: false },
            render: (context) => renderPicker(context, false, true, 'missingRowAction')
        }),
        RemoteWorkspaceFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'With the keyboard, the Server (Workspace) row, a workspace on a remote, is focused, showing only its Edit Workspace (gear) and Remove Workspace buttons, without Open in Editor Window.'
            ],
            virtualTime: { enabled: false },
            // The last workspace row is the remote one
            render: (context) =>
                renderPicker(context, false, true, 'missingRow', [SESSION_WORKSPACES[0], REMOTE_WORKSPACE])
        }),
        WorkspacePicked: defineComponentFixture({
            labels: { kind: 'screenshot' },
            expectedVisualDescriptions: [
                'The picker reopened after picking the Product workspace shows the Product (Workspace) row checked and the pill showing Product.'
            ],
            render: (context) => renderPicker(context, true, true)
        })
    }
);
