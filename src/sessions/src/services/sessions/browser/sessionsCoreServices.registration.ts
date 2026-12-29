/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IAgentHostCustomizationService } from '@vswork/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { AgentHostCustomizationService } from '@vswork/workbench/contrib/sessions/browser/agentHostCustomizationService.js';
import { AgentHostFilterService } from '@vswork/workbench/contrib/sessions/browser/agentHostFilterService.js';
import {
    IScheduledChatsService,
    ScheduledChatsService
} from '@vswork/workbench/contrib/sessions/browser/scheduledChatsService.js';
import {
    ISessionAgentMergeService,
    SessionAgentMergeService
} from '@vswork/workbench/contrib/sessions/browser/sessionAgentMerge.js';
import { SessionComparisonService } from '@vswork/workbench/contrib/sessions/browser/sessionComparisonService.js';
import {
    ISessionDraftsService,
    SessionDraftsService
} from '@vswork/workbench/contrib/sessions/browser/sessionDraftsService.js';
import {
    ISessionGroupsService,
    SessionGroupsService
} from '@vswork/workbench/contrib/sessions/browser/sessionGroupsService.js';
import {
    FocusedSessionHostService,
    SessionHostService
} from '@vswork/workbench/contrib/sessions/browser/sessionHostService.js';
import {
    ISessionOpenTelemetryService,
    SessionOpenTelemetryService
} from '@vswork/workbench/contrib/sessions/browser/sessionOpenTelemetryService.js';
import {
    ISessionsListModelService,
    SessionsListModelService
} from '@vswork/workbench/contrib/sessions/browser/sessionsListModelService.js';
import {
    ISessionsListUndoService,
    SessionsListUndoService
} from '@vswork/workbench/contrib/sessions/browser/sessionsListUndoService.js';
import { SessionsManagementService } from '@vswork/workbench/contrib/sessions/browser/sessionsManagementService.js';
import { ISessionsNavigationService } from '@vswork/workbench/contrib/sessions/browser/sessionsNavigationService.js';
import {
    ISessionsProvidersService,
    SessionsProvidersService
} from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import {
    ISessionsRecentWorkspacesService,
    SessionsRecentWorkspacesService
} from '@vswork/workbench/contrib/sessions/browser/sessionsRecentWorkspacesService.js';
import { ISessionsService, SessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { SessionsServiceNavigationService } from '@vswork/workbench/contrib/sessions/browser/sessionsServiceNavigationService.js';
import { SessionWorkspacesService } from '@vswork/workbench/contrib/sessions/browser/sessionWorkspacesService.js';
import {
    ISideChatPlacementService,
    SideChatPlacementService
} from '@vswork/workbench/contrib/sessions/browser/sideChatPlacement.js';
import {
    IWorkspaceFolderRepositories,
    WorkspaceFolderRepositories
} from '@vswork/workbench/contrib/sessions/browser/workspaceFolderRepositories.js';
import { IAgentHostFilterService } from '@vswork/workbench/contrib/sessions/common/agentHostFilter.js';
import { ISessionComparisonService } from '@vswork/workbench/contrib/sessions/common/sessionComparison.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import {
    ChatHostOpenerService,
    IChatHostOpenerService
} from '@vswork/workbench/services/sessions/browser/chatHostOpener.js';
import {
    IFocusedSessionHostService,
    ISessionHostService
} from '@vswork/workbench/services/sessions/browser/sessionHost.js';
import {
    ISessionSectionOrderService,
    SessionSectionOrderService
} from '@vswork/workbench/services/sessions/browser/sessionSectionOrderService.js';
import {
    ISessionChangesStatsCache,
    SessionChangesStatsCache
} from '@vswork/workbench/services/sessions/common/sessionChangesStatsCache.js';
import { ISessionWorkspacesService } from '@vswork/workbench/services/sessions/common/sessionWorkspaces.js';

// The session services are implemented in modules that do not register themselves, so that a window loads them only
// when its entry point imports this module.
registerSingleton(IAgentHostFilterService, AgentHostFilterService, InstantiationType.Delayed);
registerSingleton(ISessionsProvidersService, SessionsProvidersService, InstantiationType.Delayed);
registerSingleton(IAgentHostCustomizationService, AgentHostCustomizationService, InstantiationType.Delayed);
registerSingleton(IChatHostOpenerService, ChatHostOpenerService, InstantiationType.Delayed);
registerSingleton(ISideChatPlacementService, SideChatPlacementService, InstantiationType.Delayed);
registerSingleton(ISessionsListModelService, SessionsListModelService, InstantiationType.Delayed);
registerSingleton(ISessionsListUndoService, SessionsListUndoService, InstantiationType.Delayed);
registerSingleton(ISessionChangesStatsCache, SessionChangesStatsCache, InstantiationType.Delayed);
registerSingleton(ISessionOpenTelemetryService, SessionOpenTelemetryService, InstantiationType.Delayed);
registerSingleton(ISessionsService, SessionsService, InstantiationType.Eager);
registerSingleton(ISessionsNavigationService, SessionsServiceNavigationService, InstantiationType.Delayed);
registerSingleton(ISessionHostService, SessionHostService, InstantiationType.Delayed);
registerSingleton(IFocusedSessionHostService, FocusedSessionHostService, InstantiationType.Delayed);
registerSingleton(ISessionSectionOrderService, SessionSectionOrderService, InstantiationType.Delayed);
registerSingleton(ISessionGroupsService, SessionGroupsService, InstantiationType.Delayed);
registerSingleton(ISessionAgentMergeService, SessionAgentMergeService, InstantiationType.Delayed);
registerSingleton(ISessionsRecentWorkspacesService, SessionsRecentWorkspacesService, InstantiationType.Delayed);
registerSingleton(ISessionWorkspacesService, SessionWorkspacesService, InstantiationType.Delayed);
registerSingleton(ISessionComparisonService, SessionComparisonService, InstantiationType.Delayed);
registerSingleton(ISessionsManagementService, SessionsManagementService, InstantiationType.Eager);
registerSingleton(ISessionDraftsService, SessionDraftsService, InstantiationType.Delayed);
registerSingleton(IWorkspaceFolderRepositories, WorkspaceFolderRepositories, InstantiationType.Delayed);
registerSingleton(IScheduledChatsService, ScheduledChatsService, InstantiationType.Delayed);
