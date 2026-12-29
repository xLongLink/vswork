/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './experiments/agentSessionsExperiments.contribution.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize2 } from '@vswork/core/nls.js';
import { ISubmenuItem, MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import {
    ChatSessionArchiveActionWordingSettingId,
    getChatSessionArchiveActionWording
} from '@vswork/platform/chat/common/sessionArchiveActions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../../common/contributions.js';
import { IWorkbenchEnvironmentService } from '../../../../services/environment/common/environmentService.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { AgentSessionsViewerOrientation, AgentSessionsViewerPosition } from './agentSessions.js';
import {
    CollapseAllAgentSessionSectionsAction,
    DeleteAgentSessionAction,
    DeleteAllLocalSessionsAction,
    FindAgentSessionInViewerAction,
    FocusAgentSessionsAction,
    getAgentSessionArchiveActionConstructors,
    HideAgentSessionsSidebar,
    MarkAgentSessionReadAction,
    MarkAgentSessionSectionReadAction,
    MarkAgentSessionUnreadAction,
    MarkAllAgentSessionsReadAction,
    OpenAgentSessionCustomizationsAction,
    OpenAgentSessionInEditorGroupAction,
    OpenAgentSessionInNewEditorGroupAction,
    OpenAgentSessionInNewWindowAction,
    OpenSessionsListItemCustomizationsAction,
    PinAgentSessionAction,
    RefreshAgentSessionsViewerAction,
    RenameAgentSessionAction,
    SetAgentSessionsOrientationSideBySideAction,
    SetAgentSessionsOrientationStackedAction,
    ShowAgentSessionsSidebar,
    ToggleAgentSessionsSidebar,
    ToggleShowAgentSessionsAction,
    UnpinAgentSessionAction
} from './agentSessionsActions.js';
import { registerExternalSessionsFilterMenu } from './externalSessionsFilterMenu.js';
import { LocalAgentsSessionsController } from './localAgentSessionsController.js';

//#region Actions and Menus

registerAction2(FocusAgentSessionsAction);
registerAction2(MarkAllAgentSessionsReadAction);
registerAction2(MarkAgentSessionSectionReadAction);
registerAction2(CollapseAllAgentSessionSectionsAction);
registerAction2(PinAgentSessionAction);
registerAction2(UnpinAgentSessionAction);
registerAction2(RenameAgentSessionAction);
registerAction2(DeleteAgentSessionAction);
registerAction2(DeleteAllLocalSessionsAction);
registerAction2(OpenAgentSessionInNewWindowAction);
registerAction2(OpenAgentSessionInEditorGroupAction);
registerAction2(OpenAgentSessionInNewEditorGroupAction);
registerAction2(OpenAgentSessionCustomizationsAction);
registerAction2(OpenSessionsListItemCustomizationsAction);
registerAction2(RefreshAgentSessionsViewerAction);
registerAction2(FindAgentSessionInViewerAction);
registerExternalSessionsFilterMenu(
    MenuId.AgentSessionsViewerFilterSubMenu,
    MenuId.AgentSessionsExternalFilterSubMenu,
    '2_external'
);
registerAction2(ShowAgentSessionsSidebar);
registerAction2(HideAgentSessionsSidebar);

class AgentSessionReadActionsContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.agentSessionReadActions';

    constructor(
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService
    ) {
        super();
        if (!environmentService.isSessionsWindow) {
            this._register(registerAction2(MarkAgentSessionUnreadAction));
            this._register(registerAction2(MarkAgentSessionReadAction));
        }
    }
}

registerWorkbenchContribution2(
    AgentSessionReadActionsContribution.ID,
    AgentSessionReadActionsContribution,
    WorkbenchPhase.BlockStartup
);

class AgentSessionArchiveActionsContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.agentSessionArchiveActions';

    private readonly actionRegistrations = this._register(new DisposableStore());

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService
    ) {
        super();
        this.registerActions();
        this._register(
            this.configurationService.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration(ChatSessionArchiveActionWordingSettingId)) {
                    this.registerActions();
                }
            })
        );
    }

    private registerActions(): void {
        this.actionRegistrations.clear();
        const wording = getChatSessionArchiveActionWording(this.configurationService);
        for (const action of getAgentSessionArchiveActionConstructors(wording)) {
            this.actionRegistrations.add(registerAction2(action));
        }
    }
}

registerWorkbenchContribution2(
    AgentSessionArchiveActionsContribution.ID,
    AgentSessionArchiveActionsContribution,
    WorkbenchPhase.BlockStartup
);
registerAction2(ToggleAgentSessionsSidebar);
registerAction2(ToggleShowAgentSessionsAction);
registerAction2(SetAgentSessionsOrientationStackedAction);
registerAction2(SetAgentSessionsOrientationSideBySideAction);

// --- Agent Sessions Toolbar

MenuRegistry.appendMenuItem(MenuId.AgentSessionsToolbar, {
    submenu: MenuId.AgentSessionsViewerFilterSubMenu,
    title: localize2('filterAgentSessions', 'Filter Agent Sessions'),
    group: 'navigation',
    order: 3,
    icon: Codicon.filter
} satisfies ISubmenuItem);

MenuRegistry.appendMenuItem(MenuId.AgentSessionsToolbar, {
    command: {
        id: ShowAgentSessionsSidebar.ID,
        title: ShowAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarRightOff
    },
    group: 'navigation',
    order: 5,
    when: ContextKeyExpr.and(
        ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.Stacked),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Right)
    )
});

MenuRegistry.appendMenuItem(MenuId.AgentSessionsToolbar, {
    command: {
        id: ShowAgentSessionsSidebar.ID,
        title: ShowAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarLeftOff
    },
    group: 'navigation',
    order: 5,
    when: ContextKeyExpr.and(
        ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.Stacked),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Left)
    )
});

MenuRegistry.appendMenuItem(MenuId.AgentSessionsToolbar, {
    command: {
        id: HideAgentSessionsSidebar.ID,
        title: HideAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarRight
    },
    group: 'navigation',
    order: 5,
    when: ContextKeyExpr.and(
        ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.SideBySide),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Right)
    )
});

MenuRegistry.appendMenuItem(MenuId.AgentSessionsToolbar, {
    command: {
        id: HideAgentSessionsSidebar.ID,
        title: HideAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarLeft
    },
    group: 'navigation',
    order: 5,
    when: ContextKeyExpr.and(
        ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.SideBySide),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Left)
    )
});

// --- Sessions Title Toolbar

MenuRegistry.appendMenuItem(MenuId.ChatViewSessionTitleToolbar, {
    command: {
        id: ShowAgentSessionsSidebar.ID,
        title: ShowAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarLeftOff
    },
    group: 'navigation',
    order: 1,
    when: ContextKeyExpr.and(
        ContextKeyExpr.or(
            ChatContextKeys.agentSessionsViewerVisible.negate(),
            ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.Stacked)
        ),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Left)
    )
});

MenuRegistry.appendMenuItem(MenuId.ChatViewSessionTitleToolbar, {
    command: {
        id: ShowAgentSessionsSidebar.ID,
        title: ShowAgentSessionsSidebar.TITLE,
        icon: Codicon.layoutSidebarRightOff
    },
    group: 'navigation',
    order: 1,
    when: ContextKeyExpr.and(
        ContextKeyExpr.or(
            ChatContextKeys.agentSessionsViewerVisible.negate(),
            ChatContextKeys.agentSessionsViewerOrientation.isEqualTo(AgentSessionsViewerOrientation.Stacked)
        ),
        ChatContextKeys.agentSessionsViewerPosition.isEqualTo(AgentSessionsViewerPosition.Right)
    )
});

//#endregion

//#region Workbench Contributions

registerWorkbenchContribution2(
    LocalAgentsSessionsController.ID,
    LocalAgentsSessionsController,
    WorkbenchPhase.AfterRestored
);

//#endregion
