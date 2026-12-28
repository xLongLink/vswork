/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Mobile's service allow-list; full entries preserve their own registration order.

//#region --- editor/workbench core

import "@vswork/editor/editor.all.js";
import { getColorRegistry } from "@vswork/platform/theme/common/colorUtils.js";
import { PANEL_BACKGROUND } from "@vswork/workbench/common/theme.js";
import { TERMINAL_BACKGROUND_COLOR } from "@vswork/workbench/contrib/terminal/common/terminalColorRegistry.js";

import "@vswork/workbench/api/browser/extensionHost.contribution.js";
import "@vswork/workbench/browser/workbench.contribution.js";
import "@vswork/workbench/contrib/modernUI/browser/media/notificationsDialogs.css";
import { agentsPanelBackground } from "@vswork/workbench/contrib/sessions/common/theme.js";
import "./common/sizes.js";

getColorRegistry().updateDefaultColor(PANEL_BACKGROUND, agentsPanelBackground);
getColorRegistry().updateDefaultColor(
  TERMINAL_BACKGROUND_COLOR,
  agentsPanelBackground,
);

//#endregion

//#region --- API Extension Points

import "@vswork/workbench/services/actions/common/menusExtensionPoint.js";
import "@vswork/workbench/api/common/configurationExtensionPoint.js";
import "@vswork/workbench/api/browser/viewsExtensionPoint.js";

//#endregion

//#region --- workbench parts

import "@vswork/workbench/browser/parts/editor/editor.contribution.js";
// import '@vswork/workbench/browser/parts/editor/editorParts.js';
// import '@vswork/workbench/browser/parts/paneCompositePartService.js';
import "@vswork/workbench/browser/parts/banner/bannerPart.js";
import "@vswork/workbench/browser/parts/statusbar/statusbarPart.js";

//#endregion

//#region --- workbench services

import "@vswork/platform/actions/common/actions.contribution.js";
import "@vswork/platform/undoRedo/common/undoRedoService.js";
import "@vswork/platform/mcp/common/mcpResourceScannerService.js";
import "@vswork/workbench/services/workspaces/common/editSessionIdentityService.js";
import "@vswork/workbench/services/workspaces/common/canonicalUriService.js";
import "@vswork/workbench/services/workspaces/common/workspaceFolderLocationService.js";
import "@vswork/workbench/services/extensions/browser/extensionUrlHandler.js";
import "@vswork/workbench/services/keybinding/common/keybindingEditing.js";
import "@vswork/workbench/services/decorations/browser/decorationsService.js";
import "@vswork/workbench/services/dialogs/common/dialogService.js";
import "@vswork/workbench/services/progress/browser/progressService.js";
import "@vswork/workbench/services/editor/browser/codeEditorService.js";
import "@vswork/workbench/services/preferences/browser/preferencesService.js";
import "@vswork/workbench/services/agentsMode/browser/browserAgentsModeService.js";
import "@vswork/workbench/services/configuration/common/jsonEditingService.js";
import "@vswork/workbench/services/textmodelResolver/common/textModelResolverService.js";
import "@vswork/workbench/services/editor/browser/editorService.js";
import "@vswork/workbench/services/editor/browser/editorResolverService.js";
import "@vswork/workbench/services/aiEmbeddingVector/common/aiEmbeddingVectorService.js";
import "@vswork/workbench/services/aiRelatedInformation/common/aiRelatedInformationService.js";
import "@vswork/workbench/services/aiSettingsSearch/common/aiSettingsSearchService.js";
import "@vswork/workbench/services/history/browser/historyService.js";
import "@vswork/workbench/services/activity/browser/activityService.js";
import "@vswork/workbench/services/keybinding/browser/keybindingService.js";
import "@vswork/workbench/services/untitled/common/untitledTextEditorService.js";
import "@vswork/workbench/services/textresourceProperties/common/textResourcePropertiesService.js";
import "@vswork/workbench/services/textfile/common/textEditorService.js";
import "@vswork/workbench/services/language/common/languageService.js";
import "@vswork/workbench/services/model/common/modelService.js";
import "@vswork/workbench/services/notebook/common/notebookDocumentService.js";
import "@vswork/workbench/services/commands/common/commandService.js";
import "@vswork/workbench/services/themes/browser/workbenchThemeService.js";
import "@vswork/workbench/services/label/common/labelService.js";
import "@vswork/workbench/services/extensions/common/extensionManifestPropertiesService.js";
import "@vswork/workbench/services/extensionManagement/common/extensionGalleryService.js";
import "@vswork/workbench/services/extensionManagement/browser/extensionEnablementService.js";
import "@vswork/workbench/services/extensionManagement/browser/builtinExtensionsScannerService.js";
import "@vswork/workbench/services/extensionRecommendations/common/extensionIgnoredRecommendationsService.js";
import "@vswork/workbench/services/extensionRecommendations/common/workspaceExtensionsConfig.js";
import "@vswork/workbench/services/extensionManagement/common/extensionFeaturesManagemetService.js";
import "@vswork/workbench/services/notification/common/notificationService.js";
import "@vswork/workbench/services/userDataSync/common/userDataSyncUtil.js";
import "@vswork/workbench/services/userDataProfile/browser/userDataProfileImportExportService.js";
import "@vswork/workbench/services/userDataProfile/browser/userDataProfileManagement.js";
import "@vswork/workbench/services/userDataProfile/common/remoteUserDataProfiles.js";
import "@vswork/workbench/services/remote/common/remoteExplorerService.js";
import "@vswork/workbench/services/remote/common/remoteExtensionsScanner.js";
import "@vswork/workbench/services/terminal/common/embedderTerminalService.js";
import "@vswork/workbench/services/workingCopy/common/workingCopyService.js";
import "@vswork/workbench/services/workingCopy/common/workingCopyFileService.js";
import "@vswork/workbench/services/workingCopy/common/workingCopyEditorService.js";
import "@vswork/workbench/services/filesConfiguration/common/filesConfigurationService.js";
import "@vswork/workbench/services/views/browser/viewDescriptorService.js";
import "@vswork/workbench/services/views/browser/viewsService.js";
import "@vswork/workbench/services/quickinput/browser/quickInputService.js";
import "@vswork/workbench/services/userDataSync/browser/userDataSyncWorkbenchService.js";
import "@vswork/workbench/services/authentication/browser/authenticationService.js";
import "@vswork/workbench/services/authentication/browser/authenticationExtensionsService.js";
import "@vswork/workbench/services/authentication/browser/authenticationUsageService.js";
import "@vswork/workbench/services/authentication/browser/authenticationAccessService.js";
import "@vswork/workbench/services/authentication/browser/authenticationMcpUsageService.js";
import "@vswork/workbench/services/authentication/browser/authenticationMcpAccessService.js";
import "@vswork/workbench/services/authentication/browser/authenticationMcpService.js";
import "@vswork/workbench/services/authentication/browser/dynamicAuthenticationProviderStorageService.js";
import "@vswork/workbench/services/authentication/browser/authenticationQueryService.js";
import "@vswork/workbench/services/github/browser/githubService.js";
import "@vswork/platform/hover/browser/hoverService.js";
import "@vswork/platform/userInteraction/browser/userInteractionServiceImpl.js";
import "@vswork/workbench/services/assignment/common/assignmentService.js";
import "@vswork/workbench/services/languageDetection/browser/languageDetectionWorkerServiceImpl.js";
import "@vswork/editor/common/services/languageFeaturesService.js";
import "@vswork/editor/common/services/semanticTokensStylingService.js";
import "@vswork/editor/common/services/treeViewsDndService.js";
import "@vswork/workbench/services/textMate/browser/textMateTokenizationFeature.contribution.js";
import "@vswork/workbench/services/treeSitter/browser/treeSitter.contribution.js";
import "@vswork/workbench/services/userActivity/common/userActivityService.js";
import "@vswork/workbench/services/userActivity/browser/userActivityBrowser.js";
import "@vswork/workbench/services/userAttention/browser/userAttentionBrowser.js";
import "@vswork/workbench/services/editor/browser/editorPaneService.js";
import "@vswork/workbench/services/editor/common/customEditorLabelService.js";
import "@vswork/workbench/services/dataChannel/browser/dataChannelService.js";
import "@vswork/workbench/services/inlineCompletions/common/inlineCompletionsUnification.js";
import "@vswork/workbench/services/chat/common/chatEntitlementService.js";
import "@vswork/workbench/services/log/common/defaultLogLevels.js";
import "@vswork/workbench/services/agentHost/common/agentHostResourceService.js";
import "@vswork/agents/browser/agentHostEnablementService.js";

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { GlobalExtensionEnablementService } from "@vswork/platform/extensionManagement/common/extensionEnablementService.js";
import {
  IAllowedExtensionsService,
  IGlobalExtensionEnablementService,
} from "@vswork/platform/extensionManagement/common/extensionManagement.js";
import { ContextViewService } from "@vswork/platform/contextview/browser/contextViewService.js";
import { IContextViewService } from "@vswork/platform/contextview/browser/contextView.js";
import {
  ArtifactIntegrationRegistry,
  IArtifactIntegrationRegistry,
} from "@vswork/platform/artifactIntegrations/common/artifactIntegrationRegistry.js";
import {
  IListService,
  ListService,
} from "@vswork/platform/list/browser/listService.js";
import { MarkerDecorationsService } from "@vswork/editor/common/services/markerDecorationsService.js";
import { IMarkerDecorationsService } from "@vswork/editor/common/services/markerDecorations.js";
import { IMarkerService } from "@vswork/platform/markers/common/markers.js";
import { MarkerService } from "@vswork/platform/markers/common/markerService.js";
import { ContextKeyService } from "@vswork/platform/contextkey/browser/contextKeyService.js";
import { IContextKeyService } from "@vswork/platform/contextkey/common/contextkey.js";
import { ITextResourceConfigurationService } from "@vswork/editor/common/services/textResourceConfiguration.js";
import { TextResourceConfigurationService } from "@vswork/editor/common/services/textResourceConfigurationService.js";
import { IDownloadService } from "@vswork/platform/download/common/download.js";
import { DownloadService } from "@vswork/platform/download/common/downloadService.js";
import { OpenerService } from "@vswork/editor/browser/services/openerService.js";
import { IOpenerService } from "@vswork/platform/opener/common/opener.js";
import {
  IgnoredExtensionsManagementService,
  IIgnoredExtensionsManagementService,
} from "@vswork/platform/userDataSync/common/ignoredExtensions.js";
import {
  ExtensionStorageService,
  IExtensionStorageService,
} from "@vswork/platform/extensionManagement/common/extensionStorage.js";
import { IUserDataSyncLogService } from "@vswork/platform/userDataSync/common/userDataSync.js";
import { UserDataSyncLogService } from "@vswork/platform/userDataSync/common/userDataSyncLog.js";
import { AllowedExtensionsService } from "@vswork/platform/extensionManagement/common/allowedExtensionsService.js";
import {
  IAllowedMcpServersService,
  IMcpGalleryService,
} from "@vswork/platform/mcp/common/mcpManagement.js";
import { McpGalleryService } from "@vswork/platform/mcp/common/mcpGalleryService.js";
import { AllowedMcpServersService } from "@vswork/platform/mcp/common/allowedMcpServersService.js";
import { IWebWorkerService } from "@vswork/platform/webWorker/browser/webWorkerService.js";
import { WebWorkerService } from "@vswork/platform/webWorker/browser/webWorkerServiceImpl.js";
import {
  ISessionsSetUpService,
  SessionsSetUpService,
} from "./browser/sessionsSetUpService.js";
import {
  AgentHostMcpOAuthMetadataService,
  IAgentHostMcpOAuthMetadataService,
} from "@vswork/agents/common/agentHostMcpOAuthMetadataService.js";

registerSingleton(
  IArtifactIntegrationRegistry,
  ArtifactIntegrationRegistry,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncLogService,
  UserDataSyncLogService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAllowedExtensionsService,
  AllowedExtensionsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IIgnoredExtensionsManagementService,
  IgnoredExtensionsManagementService,
  InstantiationType.Delayed,
);
registerSingleton(
  IGlobalExtensionEnablementService,
  GlobalExtensionEnablementService,
  InstantiationType.Delayed,
);
registerSingleton(
  IExtensionStorageService,
  ExtensionStorageService,
  InstantiationType.Delayed,
);
registerSingleton(
  IContextViewService,
  ContextViewService,
  InstantiationType.Delayed,
);
registerSingleton(IListService, ListService, InstantiationType.Delayed);
registerSingleton(
  IMarkerDecorationsService,
  MarkerDecorationsService,
  InstantiationType.Delayed,
);
registerSingleton(IMarkerService, MarkerService, InstantiationType.Delayed);
registerSingleton(
  IContextKeyService,
  ContextKeyService,
  InstantiationType.Delayed,
);
registerSingleton(
  ITextResourceConfigurationService,
  TextResourceConfigurationService,
  InstantiationType.Delayed,
);
registerSingleton(IDownloadService, DownloadService, InstantiationType.Delayed);
registerSingleton(IOpenerService, OpenerService, InstantiationType.Delayed);
registerSingleton(
  IWebWorkerService,
  WebWorkerService,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpGalleryService,
  McpGalleryService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAllowedMcpServersService,
  AllowedMcpServersService,
  InstantiationType.Delayed,
);
registerSingleton(
  ISessionsSetUpService,
  SessionsSetUpService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentHostMcpOAuthMetadataService,
  AgentHostMcpOAuthMetadataService,
  InstantiationType.Delayed,
);

//#endregion

//#region --- shared services registered by contribution areas

// Testing (service)
import {
  NullTestProfileService,
  NullTestResultService,
  NullTestService,
} from "@vswork/workbench/contrib/testing/common/nullTestingService.js";
import { ITestProfileService } from "@vswork/workbench/contrib/testing/common/testProfileService.js";
import { ITestResultService } from "@vswork/workbench/contrib/testing/common/testResultService.js";
import { ITestService } from "@vswork/workbench/contrib/testing/common/testService.js";
registerSingleton(ITestService, NullTestService, InstantiationType.Delayed);
registerSingleton(
  ITestProfileService,
  NullTestProfileService,
  InstantiationType.Delayed,
);
registerSingleton(
  ITestResultService,
  NullTestResultService,
  InstantiationType.Delayed,
);

// Debug (service)
import {
  NullDebugService,
  NullDebugVisualizerService,
} from "@vswork/workbench/contrib/debug/common/nullDebugService.js";
import { IDebugService } from "@vswork/workbench/contrib/debug/common/debug.js";
import { IDebugVisualizerService } from "@vswork/workbench/contrib/debug/common/debugVisualizers.js";
registerSingleton(IDebugService, NullDebugService, InstantiationType.Delayed);
registerSingleton(
  IDebugVisualizerService,
  NullDebugVisualizerService,
  InstantiationType.Delayed,
);

// Extensions Management
import { IExtensionsWorkbenchService } from "@vswork/workbench/contrib/extensions/common/extensions.js";
import { ExtensionsWorkbenchService } from "@vswork/workbench/contrib/extensions/browser/extensionsWorkbenchService.js";
import { IExtensionRecommendationNotificationService } from "@vswork/platform/extensionRecommendations/common/extensionRecommendations.js";
import { NullExtensionRecommendationNotificationService } from "./services/extensionRecommendations/common/extensionRecommendationNotificationService.js";
registerSingleton(
  IExtensionsWorkbenchService,
  ExtensionsWorkbenchService,
  InstantiationType.Eager /* Auto updates extensions */,
);
registerSingleton(
  IExtensionRecommendationNotificationService,
  NullExtensionRecommendationNotificationService,
  InstantiationType.Delayed,
);

//#endregion
