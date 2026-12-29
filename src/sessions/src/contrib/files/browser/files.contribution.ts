/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { getErrorMessage } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { AGENT_HOST_SCHEME } from '@vswork/platform/agentHost/common/agentHostUri.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IListService } from '@vswork/platform/list/browser/listService.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';
import { resolveCommandsContext } from '@vswork/workbench/browser/parts/editor/editorCommandsContext.js';
import { ViewPaneContainer } from '@vswork/workbench/browser/parts/views/viewPaneContainer.js';
import {
    ActiveEditorContext,
    IsSessionsWindowContext,
    ResourceContextKey,
    WorkspaceFolderCountContext
} from '@vswork/workbench/common/contextkeys.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '@vswork/workbench/common/editor.js';
import {
    Extensions as ViewContainerExtensions,
    IViewContainersRegistry,
    IViewsRegistry,
    ViewContainerLocation,
    WindowEnablement
} from '@vswork/workbench/common/views.js';
import { FileDownload } from '@vswork/workbench/contrib/files/browser/fileImportExport.js';
import { ExplorerView } from '@vswork/workbench/contrib/files/browser/views/explorerView.js';
import { SESSIONS_FILES_CONTAINER_ID, SESSIONS_FILES_VIEW_ID } from '@vswork/workbench/contrib/files/common/files.js';
import { EmptyFileEditorInput } from '@vswork/workbench/contrib/sessions/browser/emptyFileEditorInput.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import {
    DesktopLayoutContext,
    IsPhoneLayoutContext,
    IsQuickChatSessionContext,
    SessionHasWorkspaceContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { IEditorGroupsService } from '@vswork/workbench/services/editor/common/editorGroupsService.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';
import { IViewsService } from '@vswork/workbench/services/views/common/viewsService.js';

import { SESSIONS_FILES_EMPTY_VIEW_ID, SessionsExplorerEmptyView, SessionsExplorerView } from './filesView.js';

const filesViewIcon = registerIcon(
    'sessions-files-view-icon',
    Codicon.files,
    localize2('sessionsFilesViewIcon', 'View icon of the files view in the sessions window.').value
);

const viewContainerRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);

// Files view container
const filesViewContainer = viewContainerRegistry.registerViewContainer(
    {
        id: SESSIONS_FILES_CONTAINER_ID,
        title: localize2('files', 'Files'),
        icon: filesViewIcon,
        order: 11,
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
            SESSIONS_FILES_CONTAINER_ID,
            { mergeViewWithContainerWhenSingleView: true }
        ]),
        storageId: SESSIONS_FILES_CONTAINER_ID,
        hideIfEmpty: true,
        openCommandActionDescriptor: {
            id: SESSIONS_FILES_CONTAINER_ID,
            title: localize2('explore', 'Explorer'),
            mnemonicTitle: localize({ key: 'miFiles', comment: ['&& denotes a mnemonic'] }, 'Fil&&es'),
            keybindings: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE },
            order: 0
        },
        windowEnablement: WindowEnablement.Sessions
    },
    ViewContainerLocation.AuxiliaryBar,
    { isDefault: true }
);

export class RegisterFilesViewContribution implements IWorkbenchContribution {
    static readonly ID = 'sessions.registerFilesView';

    constructor() {
        const viewsRegistry = Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry);

        // Re-register the explorer view inside the new Files container
        viewsRegistry.registerViews(
            [
                {
                    id: SESSIONS_FILES_VIEW_ID,
                    name: localize2('files', 'Files'),
                    containerIcon: filesViewIcon,
                    ctorDescriptor: new SyncDescriptor(SessionsExplorerView),
                    canToggleVisibility: false,
                    canMoveView: false,
                    when: ContextKeyExpr.and(
                        WorkspaceFolderCountContext.notEqualsTo('0'),
                        IsPhoneLayoutContext.negate(),
                        SessionHasWorkspaceContext
                    ),
                    windowEnablement: WindowEnablement.Sessions
                }
            ],
            filesViewContainer
        );

        // Register an empty view to show when there are no workspace folders
        viewsRegistry.registerViews(
            [
                {
                    id: SESSIONS_FILES_EMPTY_VIEW_ID,
                    name: localize2('files', 'Files'),
                    containerIcon: filesViewIcon,
                    ctorDescriptor: new SyncDescriptor(SessionsExplorerEmptyView),
                    canToggleVisibility: false,
                    canMoveView: false,
                    when: ContextKeyExpr.and(
                        IsPhoneLayoutContext.negate(),
                        ContextKeyExpr.or(
                            ContextKeyExpr.and(WorkspaceFolderCountContext.isEqualTo('0'), SessionHasWorkspaceContext),
                            ContextKeyExpr.and(DesktopLayoutContext, IsQuickChatSessionContext)
                        )
                    ),
                    windowEnablement: WindowEnablement.Sessions
                }
            ],
            filesViewContainer
        );
    }
}

registerWorkbenchContribution2(
    RegisterFilesViewContribution.ID,
    RegisterFilesViewContribution,
    WorkbenchPhase.BlockStartup
);

export class DownloadRemoteFileAction extends Action2 {
    static readonly ID = 'sessions.files.action.downloadRemoteFile';

    constructor() {
        const precondition = ContextKeyExpr.and(
            IsSessionsWindowContext,
            ActiveEditorContext.notEqualsTo(EmptyFileEditorInput.EDITOR_ID),
            ResourceContextKey.IsFileSystemResource,
            ContextKeyExpr.or(
                ResourceContextKey.Scheme.isEqualTo(AGENT_HOST_SCHEME),
                ResourceContextKey.Scheme.isEqualTo(Schemas.vscodeRemote)
            )
        );
        super({
            id: DownloadRemoteFileAction.ID,
            title: localize2('downloadRemoteFile', 'Download...'),
            icon: Codicon.cloudDownload,
            precondition,
            menu: [
                {
                    id: Menus.SessionsEditorTitle,
                    group: '2_download',
                    when: ContextKeyExpr.and(precondition, DesktopLayoutContext)
                },
                {
                    id: MenuId.EditorTitle,
                    group: 'navigation',
                    when: ContextKeyExpr.and(precondition, DesktopLayoutContext.negate())
                }
            ]
        });
    }

    async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
        const editorService = accessor.get(IEditorService);
        const fileService = accessor.get(IFileService);
        const notificationService = accessor.get(INotificationService);
        const instantiationService = accessor.get(IInstantiationService);
        const context = resolveCommandsContext(
            args,
            editorService,
            accessor.get(IEditorGroupsService),
            accessor.get(IListService)
        );
        const resources = context.groupedEditors
            .flatMap((group) => group.editors)
            .map((editor) =>
                EditorResourceAccessor.getCanonicalUri(editor, { supportSideBySide: SideBySideEditor.PRIMARY })
            )
            .filter(
                (resource): resource is URI =>
                    resource !== undefined &&
                    (resource.scheme === AGENT_HOST_SCHEME || resource.scheme === Schemas.vscodeRemote)
            );

        try {
            const sources = await Promise.all(resources.map((resource) => fileService.resolve(resource)));
            if (sources.length > 0) {
                await instantiationService.createInstance(FileDownload).download(sources);
            }
        } catch (error) {
            notificationService.error(error instanceof Error ? error : getErrorMessage(error));
            throw error;
        }
    }
}

registerAction2(DownloadRemoteFileAction);

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'sessions.files.action.collapseExplorerFolders',
                title: localize2('collapseExplorerFolders', 'Collapse Folders in Explorer'),
                icon: Codicon.collapseAll,
                menu: {
                    id: MenuId.ViewTitle,
                    group: '1_files',
                    order: 10,
                    when: ContextKeyExpr.equals('view', SESSIONS_FILES_VIEW_ID)
                }
            });
        }

        run(accessor: ServicesAccessor) {
            const viewsService = accessor.get(IViewsService);
            const view = viewsService.getViewWithId(SESSIONS_FILES_VIEW_ID);
            if (view !== null) {
                (view as ExplorerView).collapseAll();
            }
        }
    }
);
