/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@vswork/workbench/contrib/sessions/browser/sessionPorts/sessionPorts.contribution.js';
import './sessionDesktop.contribution.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IViewPaneLocationColors } from '@vswork/workbench/browser/parts/views/viewPane.js';
import { ViewPaneContainer } from '@vswork/workbench/browser/parts/views/viewPaneContainer.js';
import {
    ActivePanelContext,
    IsAuxiliaryWindowContext,
    PanelVisibleContext
} from '@vswork/workbench/common/contextkeys.js';
import {
    Extensions as ViewContainerExtensions,
    IViewContainersRegistry,
    IViewsRegistry,
    ViewContainerLocation,
    WindowEnablement
} from '@vswork/workbench/common/views.js';
import { portsViewIcon } from '@vswork/workbench/contrib/remote/browser/remoteIcons.js';
import { Menus, SessionActivityBarGroup } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { MainWindowSessionPortsService } from '@vswork/workbench/contrib/sessions/browser/sessionPorts/sessionPortsService.js';
import { SessionPortsView } from '@vswork/workbench/contrib/sessions/browser/sessionPorts/sessionPortsView.js';
import {
    SESSION_PORTS_VIEW_ID,
    SessionPortsAvailable
} from '@vswork/workbench/contrib/sessions/common/sessionPorts.js';
import { agentsPanelBackground } from '@vswork/workbench/contrib/sessions/common/theme.js';
import { ISessionPortsService } from '@vswork/workbench/services/sessions/common/sessionPorts.js';

import { CustomViewVisibleContext } from '../../../common/agentsWindowContextKeys.js';

registerSingleton(ISessionPortsService, MainWindowSessionPortsService, InstantiationType.Delayed);

const SESSION_PORTS_CONTAINER_ID = 'workbench.sessions.panel.portsContainer';

/** The Ports view in the panel of the Agents window, which has its own background. */
class AgentsSessionPortsView extends SessionPortsView {
    protected override getLocationBasedColors(): IViewPaneLocationColors {
        const colors = super.getLocationBasedColors();
        return {
            ...colors,
            background: agentsPanelBackground,
            listOverrideStyles: { ...colors.listOverrideStyles, listBackground: agentsPanelBackground }
        };
    }
}

const portsViewContainer = Registry.as<IViewContainersRegistry>(
    ViewContainerExtensions.ViewContainersRegistry
).registerViewContainer(
    {
        id: SESSION_PORTS_CONTAINER_ID,
        title: localize2('sessionPorts.containerTitle', 'Ports'),
        icon: portsViewIcon,
        order: 4,
        ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [
            SESSION_PORTS_CONTAINER_ID,
            { mergeViewWithContainerWhenSingleView: true }
        ]),
        storageId: SESSION_PORTS_CONTAINER_ID,
        hideIfEmpty: true,
        windowEnablement: WindowEnablement.Sessions
    },
    ViewContainerLocation.Panel,
    { doNotRegisterOpenCommand: true }
);

Registry.as<IViewsRegistry>(ViewContainerExtensions.ViewsRegistry).registerViews(
    [
        {
            id: SESSION_PORTS_VIEW_ID,
            name: localize2('sessionPorts.viewName', 'Ports'),
            containerIcon: portsViewIcon,
            ctorDescriptor: new SyncDescriptor(AgentsSessionPortsView),
            canToggleVisibility: false,
            canMoveView: false,
            when: SessionPortsAvailable,
            windowEnablement: WindowEnablement.Sessions
        }
    ],
    portsViewContainer
);

// Reveals the Ports panel between the terminal and the panel toggle. Checked while the panel shows it,
// when activating the entry hides the panel, like the terminal entry.
MenuRegistry.appendMenuItem(Menus.SessionActivityBar, {
    command: {
        id: `${SESSION_PORTS_VIEW_ID}.focus`,
        title: localize('sessionActivityBar.ports', 'Ports'),
        icon: portsViewIcon,
        precondition: CustomViewVisibleContext.negate(),
        toggled: ContextKeyExpr.and(PanelVisibleContext, ActivePanelContext.isEqualTo(SESSION_PORTS_CONTAINER_ID))
    },
    group: SessionActivityBarGroup.Panel,
    order: 0.5,
    when: ContextKeyExpr.and(IsAuxiliaryWindowContext.toNegated(), SessionPortsAvailable)
});
