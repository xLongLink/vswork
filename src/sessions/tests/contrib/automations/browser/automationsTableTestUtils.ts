/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    IExtensionRemoteAgentHost,
    IExtensionRemoteAgentHostsService
} from '@vswork/agents/common/extensionRemoteAgentHosts.js';
import { IMissionControlEnvironmentService } from '@vswork/agents/common/missionControlEnvironment.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore, markAsSingleton } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { ExtUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { getChatSessionArchiveActionWording } from '@vswork/platform/chat/common/sessionArchiveActions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService, OpenOptions } from '@vswork/platform/opener/common/opener.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IAutomationDescriptor, IAutomationRun } from '@vswork/workbench/contrib/chat/common/automations/automation.js';
import {
    AutomationCatalogueState,
    IAutomationProviderConfiguration,
    IAutomationProviderDescriptor,
    IAutomationRefreshOptions,
    IAutomationService
} from '@vswork/workbench/contrib/chat/common/automations/automationService.js';
import { IChatService } from '@vswork/workbench/contrib/chat/common/chatService/chatService.js';
import { IChatModel } from '@vswork/workbench/contrib/chat/common/model/chatModel.js';
import { IAgentPluginService } from '@vswork/workbench/contrib/chat/common/plugins/agentPluginService.js';
import { IChatSessionAttentionService } from '@vswork/workbench/contrib/chat/common/sessionObserver/chatSessionObserver.js';
import { IVoicePlaybackService } from '@vswork/workbench/contrib/chat/common/voicePlaybackService.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { ISessionsListModelService } from '@vswork/workbench/contrib/sessions/browser/sessionsListModelService.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import {
    ISessionChange,
    ISessionsChangeEvent,
    ISessionsManagementService
} from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { ISession } from '@vswork/workbench/services/sessions/common/session.js';
import { stubSessionsService } from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';

import { AgentsWindowMenus } from '../../../../src/browser/agentsWindowMenus.js';
import { registerAutomationHistoryItemActions } from '../../../../src/contrib/automations/browser/automationRunHistory.js';
import { TestSessionsManagementService } from '../../sessions/browser/sessionsListTestUtils.js';

let fixtureHistoryMenusRegistered = false;

export function registerAutomationHistoryFixtureMenus(): void {
    if (!fixtureHistoryMenusRegistered) {
        fixtureHistoryMenusRegistered = true;
        const wording = getChatSessionArchiveActionWording(new TestConfigurationService());
        markAsSingleton(
            registerAutomationHistoryItemActions(
                wording,
                Menus.AutomationsHistoryItem,
                Menus.AutomationsHistoryItemContext,
                { group: '2_delete', order: 1 }
            )
        );
        markAsSingleton(
            registerAutomationHistoryItemActions(
                wording,
                AgentsWindowMenus.AutomationsModalHistoryItem,
                AgentsWindowMenus.AutomationsModalHistoryContext,
                { group: '4_manage', order: 2 }
            )
        );
    }
}

export function setupModalHistoryServices(
    instantiationService: TestInstantiationService,
    store: Pick<DisposableStore, 'add'>
) {
    const sessionsChanged = store.add(new Emitter<ISessionsChangeEvent>());
    const sessionChanged = store.add(new Emitter<readonly ISessionChange[]>());
    store.add(
        sessionsChanged.event((e) =>
            sessionChanged.fire([
                ...e.added.map((session) => ({ session, kind: 'added' as const })),
                ...e.removed.map((session) => ({ session, kind: 'removed' as const })),
                ...e.changed.map((session) => ({ session, kind: 'changed' as const }))
            ])
        )
    );
    const sessions = new (class extends TestSessionsManagementService {
        override readonly onDidChangeSessions = sessionsChanged.event;
        override readonly onDidChangeSession = sessionChanged.event;
        override resolveSessionResource(resource: URI): Promise<URI> {
            return Promise.resolve(resource);
        }
    })([]);
    instantiationService.stub(ISessionsManagementService, sessions);
    instantiationService.stub(
        IAgentPluginService,
        upcastPartial<IAgentPluginService>({ plugins: constObservable([]) })
    );
    stubSessionsService(
        instantiationService,
        new (class extends mock<ISessionsService>() {
            override readonly slotPanes = constObservable([]);
            readonly activeSession = constObservable<ISession | undefined>(undefined);
            override async openSession(): Promise<void> {}
        })()
    );
    const chatModels = observableValue<Iterable<IChatModel>>('chatModels', []);
    instantiationService.stub(
        IChatService,
        new (class extends mock<IChatService>() {
            override readonly chatModels = chatModels;
        })()
    );
    instantiationService.stub(
        IUriIdentityService,
        new (class extends mock<IUriIdentityService>() {
            override readonly extUri = new ExtUri(() => false);
        })()
    );
    instantiationService.stub(
        ISessionsListModelService,
        new (class extends mock<ISessionsListModelService>() {
            override readonly onDidChange = Event.None;
            override isSessionPinned(): boolean {
                return false;
            }
            override isSessionListed(): boolean {
                return false;
            }
            override getStatusIcon() {
                return Codicon.circleSmallFilled;
            }
        })()
    );
    instantiationService.stub(
        ISessionsProvidersService,
        new (class extends mock<ISessionsProvidersService>() {
            override readonly onDidChangeProviders = Event.None;
            override getProviders() {
                return [];
            }
        })()
    );
    instantiationService.stub(
        IChatSessionAttentionService,
        new (class extends mock<IChatSessionAttentionService>() {
            override readonly onDidChangeAttention = Event.None;
            override getAttention() {
                return undefined;
            }
        })()
    );
    instantiationService.stub(
        IVoicePlaybackService,
        new (class extends mock<IVoicePlaybackService>() {
            override readonly pendingResponseVersion = constObservable(0);
            override hasPendingResponse() {
                return false;
            }
        })()
    );
    instantiationService.stub(createDecorator<object>('agentSessions'), {
        model: { observeSession: () => constObservable(undefined) }
    });
    const opened: { resource: string; options: OpenOptions | undefined }[] = [];
    instantiationService.stub(
        IOpenerService,
        new (class extends mock<IOpenerService>() {
            override open(resource: URI | string, options?: OpenOptions): Promise<boolean> {
                return asPromise(() => {
                    opened.push({ resource: resource.toString(), options });
                    return true;
                });
            }
        })()
    );
    return { sessions, sessionsChanged, sessionChanged, chatModels, opened };
}

export function tableAutomation(
    id: string,
    name: string,
    overrides: Partial<IAutomationDescriptor> = {}
): IAutomationDescriptor {
    return {
        id,
        name,
        prompt: `Review ${name}`,
        schedule: { interval: 'daily', scheduleHour: 9, scheduleMinute: 0, scheduleDay: 1 },
        target: {
            kind: 'workspace',
            folderUri: URI.file('C:\\workspaces\\sample'),
            providerId: 'local',
            isolation: { kind: 'default' }
        },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        enabled: true,
        ...overrides
    };
}

export class TableAutomationService extends mock<IAutomationService>() {
    override readonly automations = observableValue<readonly IAutomationDescriptor[]>(this, [
        tableAutomation('bravo', 'Bravo daily'),
        tableAutomation('alpha', 'Alpha manual', {
            schedule: { interval: 'manual', scheduleHour: 0, scheduleMinute: 0, scheduleDay: 0 }
        }),
        tableAutomation('charlie', 'Charlie shared', {
            ownership: 'repository',
            isCreatedByCurrentUser: true,
            enabled: false
        })
    ]);
    override readonly runs = observableValue<readonly IAutomationRun[]>(this, [
        {
            id: 'run-1',
            automationId: 'bravo',
            status: 'completed',
            trigger: 'manual',
            startedAt: '2026-01-02T09:00:00Z'
        }
    ]);
    override readonly catalogueState = observableValue<AutomationCatalogueState>(this, 'ready');
    override readonly availableProviders = constObservable<readonly IAutomationProviderDescriptor[]>([
        { id: 'local', label: 'This Computer' }
    ]);
    override readonly unavailableProviders = observableValue<readonly IAutomationProviderDescriptor[]>(this, []);
    refreshCalls = 0;
    mutable = true;
    runnable = true;
    /** Automations whose provider refuses updates while others accept them. */
    readonly locked = new Set<string>();
    /** Answers the refreshes a person asks for; background refreshes only count. */
    foregroundRefresh: (() => Promise<void>) | undefined;
    override async refresh(options?: IAutomationRefreshOptions): Promise<void> {
        this.refreshCalls++;
        if (!options?.background && this.foregroundRefresh) {
            await this.foregroundRefresh();
        }
    }
    override getAutomation(id: string): IAutomationDescriptor | undefined {
        return this.automations.get().find((automation) => automation.id === id);
    }
    override canUpdateAutomation(id: string): boolean {
        return this.mutable && !this.locked.has(id);
    }
    override canDeleteAutomation(): boolean {
        return this.mutable;
    }
    override canRunAutomation(): boolean {
        return this.runnable;
    }
    /** Automations on the `cloud` provider are cloud automations. */
    override getProviderConfiguration(providerId: string | undefined): IAutomationProviderConfiguration | undefined {
        return providerId === 'cloud'
            ? upcastPartial<IAutomationProviderConfiguration>({ timeZone: 'UTC' })
            : undefined;
    }
}

export class TableEnvironmentService extends mock<IMissionControlEnvironmentService>() {
    override readonly hosts = constObservable([]);
}

export class TableExtensionRemoteHostsService extends mock<IExtensionRemoteAgentHostsService>() {
    override readonly hosts = constObservable<readonly IExtensionRemoteAgentHost[]>([]);
}
