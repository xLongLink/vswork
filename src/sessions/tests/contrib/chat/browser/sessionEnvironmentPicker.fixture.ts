/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionRemoteAgentHostsService } from '@vswork/agents/common/extensionRemoteAgentHosts.js';
import { IMissionControlEnvironmentService } from '@vswork/agents/common/missionControlEnvironment.js';
import * as dom from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ActionWidgetService, IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { ContextViewService } from '@vswork/platform/contextview/browser/contextViewService.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import {
    ISessionCreationEnvironment,
    SessionEnvironmentPicker
} from '@vswork/workbench/contrib/sessions/browser/chat/sessionEnvironmentPicker.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { LOCAL_AGENT_HOST_PROVIDER_ID } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';
import '@vswork/workbench/contrib/sessions/browser/chat/media/chatWidget.css';

const local: ISessionCreationEnvironment = {
    id: 'local',
    kind: 'local',
    label: 'This Computer',
    icon: Codicon.deviceDesktop,
    providerIds: [LOCAL_AGENT_HOST_PROVIDER_ID]
};
const container: ISessionCreationEnvironment = {
    id: `container:${LOCAL_AGENT_HOST_PROVIDER_ID}`,
    kind: 'container',
    label: 'Dev Container for Folder',
    icon: Codicon.remote,
    providerIds: [LOCAL_AGENT_HOST_PROVIDER_ID]
};

async function renderEnvironmentPicker(
    { container: host, disposableStore, theme }: ComponentFixtureContext,
    detail: string | undefined
): Promise<void> {
    host.style.width = '480px';
    host.style.height = '220px';
    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: registerWorkbenchServices
    });
    instantiationService.stub(ISessionsProvidersService, {
        onDidChangeProviders: Event.None,
        getProviders: () => [],
        getProvider: () => undefined
    });
    instantiationService.stub(IMissionControlEnvironmentService, { enabled: false, hosts: constObservable([]) });
    instantiationService.stub(IExtensionRemoteAgentHostsService, { hosts: constObservable([]) });
    instantiationService.set(
        ILayoutService,
        new (class extends mock<ILayoutService>() {
            override readonly mainContainer = host;
            override readonly activeContainer = host;
            override readonly onDidLayoutContainer = Event.None;
            override getContainer() {
                return host;
            }
        })()
    );
    instantiationService.set(
        IContextViewService,
        disposableStore.add(instantiationService.createInstance(ContextViewService))
    );
    instantiationService.set(
        IActionWidgetService,
        disposableStore.add(instantiationService.createInstance(ActionWidgetService))
    );
    const picker = disposableStore.add(
        instantiationService.createInstance(
            SessionEnvironmentPicker,
            constObservable([local, container]),
            constObservable<ISessionCreationEnvironment | undefined>(local),
            async () => {},
            () => [],
            (environment) => (environment === container ? detail : undefined)
        )
    );
    const row = dom.append(host, dom.$('.new-chat-session-options'));
    disposableStore.add(picker.render(row));
    picker.showPicker();
    await new Promise<void>((resolve) => {
        dom.getWindow(host).requestAnimationFrame(() => resolve());
    });
}

export default defineThemedFixtureGroup(
    { path: 'sessions/chat/environmentPicker/' },
    {
        DevContainerForSeveralFolders: defineComponentFixture({
            render: (context) =>
                renderEnvironmentPicker(
                    context,
                    'Uses one folder; the other folders of this workspace are not included'
                )
        }),
        DevContainerForOneFolder: defineComponentFixture({
            render: (context) => renderEnvironmentPicker(context, undefined)
        })
    }
);
