/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionRemoteAgentHostsService } from '@vswork/agents/common/extensionRemoteAgentHosts.js';
import { IMissionControlEnvironmentService } from '@vswork/agents/common/missionControlEnvironment.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { ChatAutomationsEnabledContext } from '@vswork/workbench/contrib/chat/common/automations/automationsEnabled.js';
import { IAutomationService } from '@vswork/workbench/contrib/chat/common/automations/automationService.js';
import { SessionStatus } from '@vswork/workbench/services/sessions/common/session.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices,
    waitForFixtureDomCondition
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';

import { AutomationsModalWidget } from '../../../../src/contrib/automations/browser/automationsModalWidget.js';
import { createTestSession } from '../../sessions/browser/sessionsListTestUtils.js';
import {
    registerAutomationHistoryFixtureMenus,
    setupModalHistoryServices,
    TableAutomationService,
    TableEnvironmentService,
    TableExtensionRemoteHostsService
} from './automationsTableTestUtils.js';

registerAutomationHistoryFixtureMenus();

async function render(
    ctx: ComponentFixtureContext,
    state: 'ready' | 'empty' | 'unavailable' | 'history' | 'runs' | 'templates' = 'ready',
    width = 1100
): Promise<void> {
    ctx.container.style.width = `${width}px`;
    ctx.container.style.height = '560px';
    const automations = new TableAutomationService();
    if (state === 'empty') {
        automations.automations.set([], undefined);
    }
    if (state === 'unavailable') {
        automations.mutable = false;
        automations.runnable = false;
        automations.catalogueState.set('unavailable', undefined);
        automations.unavailableProviders.set(
            [{ id: 'local', label: 'This Computer', unavailableReasonCode: 'disconnected' }],
            undefined
        );
    }
    const instantiationService = createEditorServices(ctx.disposableStore, {
        colorTheme: ctx.theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.define(IContextKeyService, ContextKeyService);
            reg.define(IMenuService, MenuService);
            reg.defineInstance(
                IConfigurationService,
                new TestConfigurationService({ chat: { automations: { cloud: { enabled: true } } } })
            );
            reg.define(IListService, ListService);
            reg.defineInstance(IAutomationService, automations);
            reg.defineInstance(IMissionControlEnvironmentService, new TableEnvironmentService());
            reg.defineInstance(IExtensionRemoteAgentHostsService, new TableExtensionRemoteHostsService());
        }
    });
    ChatContextKeys.enabled.bindTo(instantiationService.get(IContextKeyService)).set(true);
    ChatAutomationsEnabledContext.bindTo(instantiationService.get(IContextKeyService)).set(true);
    const historyServices = setupModalHistoryServices(instantiationService, ctx.disposableStore);
    if (state === 'history' || state === 'runs') {
        const session = createTestSession('Daily review completed', { status: SessionStatus.Completed }).session;
        const alpha = createTestSession('Checked for new issues', {
            resourceId: 'alpha-run',
            status: SessionStatus.Completed
        }).session;
        historyServices.sessions.sessions = [session, alpha];
        automations.runs.set(
            [
                ...automations.runs
                    .get()
                    .map((run) => ({ ...run, sessionResource: session.resource, completedAt: '2026-01-02T09:04:00Z' })),
                ...(state === 'history'
                    ? []
                    : [
                          {
                              id: 'run-2',
                              automationId: 'alpha',
                              status: 'completed' as const,
                              trigger: 'manual' as const,
                              startedAt: '2026-01-02T08:00:00Z',
                              completedAt: '2026-01-02T08:01:00Z',
                              sessionResource: alpha.resource
                          }
                      ])
            ],
            undefined
        );
    }
    const widget = ctx.disposableStore.add(
        instantiationService.createInstance(
            AutomationsModalWidget,
            ctx.container,
            async () => {},
            async () => {}
        )
    );
    widget.layout();
    // The modal opens on Session history; the other states show the catalogue.
    const page = state === 'runs' || state === 'templates' ? state : 'all';
    ctx.container.querySelector<HTMLElement>(`.management-modal-nav-item[data-id="${page}"]`)!.click();
    widget.layout();
    if (state === 'history') {
        ctx.container.querySelectorAll<HTMLElement>('.management-modal-collection .monaco-list-row')[1].click();
        await waitForFixtureDomCondition(
            ctx.container,
            () => !!ctx.container.querySelector('.automations-modal-history .session-title'),
            ctx.disposableStore
        );
        widget.layout();
    }
}

export default defineThemedFixtureGroup(
    { path: 'sessions/automations/modal/' },
    {
        ThreeAutomations: defineComponentFixture({ render: (ctx) => render(ctx) }),
        Empty: defineComponentFixture({ render: (ctx) => render(ctx, 'empty') }),
        UnavailableProvider: defineComponentFixture({ render: (ctx) => render(ctx, 'unavailable') }),
        SelectedHistory: defineComponentFixture({ render: (ctx) => render(ctx, 'history') }),
        RunsPage: defineComponentFixture({ render: (ctx) => render(ctx, 'runs') }),
        TemplatesPage: defineComponentFixture({ render: (ctx) => render(ctx, 'templates') }),
        NarrowHistory: defineComponentFixture({ render: (ctx) => render(ctx, 'history', 400) })
    }
);
