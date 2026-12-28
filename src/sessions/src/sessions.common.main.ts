/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//#region --- editor/workbench core

import "@vswork/editor/editor.all.js";
import { getColorRegistry } from "@vswork/platform/theme/common/colorUtils.js";
import { PANEL_BACKGROUND } from "@vswork/workbench/common/theme.js";
import { TERMINAL_BACKGROUND_COLOR } from "@vswork/workbench/contrib/terminal/common/terminalColorRegistry.js";

import "@vswork/workbench/api/browser/extensionHost.contribution.js";
import "@vswork/workbench/browser/workbench.contribution.js";
import "@vswork/workbench/contrib/modernUI/browser/media/notificationsDialogs.css";
import "@vswork/workbench/contrib/modernUI/browser/media/suggestWidget.css";
import { agentsPanelBackground } from "@vswork/workbench/contrib/sessions/common/theme.js";
import "./common/sizes.js";

getColorRegistry().updateDefaultColor(PANEL_BACKGROUND, agentsPanelBackground);
getColorRegistry().updateDefaultColor(
  TERMINAL_BACKGROUND_COLOR,
  agentsPanelBackground,
);

//#endregion

//#region --- workbench actions

import "@vswork/workbench/browser/actions/textInputActions.js";
import "@vswork/workbench/browser/actions/developerActions.js";
import "@vswork/workbench/browser/actions/helpActions.js";
import "@vswork/workbench/browser/actions/listCommands.js";
// import '@vswork/workbench/browser/actions/layoutActions.js';
import "@vswork/workbench/browser/actions/navigationActions.js";
import "@vswork/workbench/browser/actions/windowActions.js";
import "@vswork/workbench/browser/actions/workspaceActions.js";
import "@vswork/workbench/browser/actions/workspaceCommands.js";
import "@vswork/workbench/browser/actions/quickAccessActions.js";
import "@vswork/workbench/browser/actions/widgetNavigationCommands.js";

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
import "@vswork/workbench/services/lifecycle/common/unattendedRestart.js";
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
import {
  ArtifactIntegrationRegistry,
  IArtifactIntegrationRegistry,
} from "@vswork/platform/artifactIntegrations/common/artifactIntegrationRegistry.js";
import { GlobalExtensionEnablementService } from "@vswork/platform/extensionManagement/common/extensionEnablementService.js";
import {
  IAllowedExtensionsService,
  IGlobalExtensionEnablementService,
} from "@vswork/platform/extensionManagement/common/extensionManagement.js";
import { ContextViewService } from "@vswork/platform/contextview/browser/contextViewService.js";
import { IContextViewService } from "@vswork/platform/contextview/browser/contextView.js";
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
  IUserDataSyncLogService,
  UserDataSyncLogService,
  InstantiationType.Delayed,
);
registerSingleton(
  IArtifactIntegrationRegistry,
  ArtifactIntegrationRegistry,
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

//#region --- workbench contributions

// Default Account
import "@vswork/workbench/services/accounts/browser/defaultAccount.js";

// Telemetry
import "@vswork/workbench/contrib/telemetry/browser/telemetry.contribution.js";
import "@vswork/workbench/services/policies/browser/policyTelemetry.contribution.js";

// Preferences
import "@vswork/workbench/contrib/preferences/browser/preferences.contribution.js";
import "@vswork/workbench/contrib/preferences/browser/keybindingsEditorContribution.js";
import "@vswork/workbench/contrib/preferences/browser/preferencesSearch.js";

// Performance
import "@vswork/workbench/contrib/performance/browser/performance.contribution.js";

// Notebook
import "@vswork/workbench/contrib/notebook/browser/notebook.contribution.js";

// Speech
import "@vswork/workbench/contrib/speech/browser/speech.contribution.js";

// Chat
import "@vswork/workbench/contrib/chat/browser/chat.shared.contribution.js";
import "@vswork/workbench/contrib/chat/browser/sessionObserver/sessionObserver.contribution.js";
//import '@vswork/workbench/contrib/inlineChat/browser/inlineChat.contribution.js';
import "@vswork/workbench/contrib/mcp/browser/mcp.contribution.js";
import "@vswork/workbench/contrib/chat/browser/chatSessions/chatSessions.contribution.js";
import "@vswork/workbench/contrib/chat/browser/contextContrib/chatContext.contribution.js";
import "@vswork/workbench/contrib/chatWindow/browser/chatWindow.contribution.js";
import "@vswork/workbench/contrib/imageCarousel/browser/imageCarousel.contribution.js";
import "@vswork/workbench/contrib/screenshotTool/browser/screenshotTool.contribution.js";

// Voice Mode (voice UI actions, settings and context keys)
import "@vswork/workbench/contrib/agentsVoice/browser/agentsVoice.contribution.js";
import "./contrib/chat/browser/voiceBridge.contribution.js";

// Interactive
import "@vswork/workbench/contrib/interactive/browser/interactive.contribution.js";

// repl
import "@vswork/workbench/contrib/replNotebook/browser/repl.contribution.js";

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

// Logs
import "@vswork/workbench/contrib/logs/common/logs.contribution.js";

// Quickaccess
import "@vswork/workbench/contrib/quickaccess/browser/quickAccess.contribution.js";

// Explorer
import "@vswork/workbench/contrib/files/browser/explorerViewlet.js";
import "@vswork/workbench/contrib/files/browser/fileActions.contribution.js";
import "@vswork/workbench/contrib/files/browser/files.contribution.js";

// Bulk Edit
import "@vswork/workbench/contrib/bulkEdit/browser/bulkEditService.js";
// import '@vswork/workbench/contrib/bulkEdit/browser/preview/bulkEdit.contribution.js';

// Rename Symbol Tracker for Inline completions.
import "@vswork/workbench/contrib/inlineCompletions/browser/renameSymbolTrackerService.js";

// Search Quick Access (file picker only, not the full search contribution)
import "@vswork/workbench/contrib/search/browser/searchQuickAccess.contribution.js";

// Search Editor
import "@vswork/workbench/contrib/searchEditor/browser/searchEditor.contribution.js";
import "@vswork/workbench/contrib/search/browser/search.common.contribution.js";
import "./contrib/search/browser/search.contribution.js";

// Sash
import "@vswork/workbench/contrib/sash/browser/sash.contribution.js";

// Git
import "@vswork/workbench/contrib/git/browser/git.contributions.js";

// SCM
import "@vswork/workbench/contrib/scm/browser/quickDiff.contribution.js";
import "@vswork/workbench/contrib/scm/browser/scm.service.contribution.js";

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

// Process Explorer
import "@vswork/workbench/contrib/processExplorer/browser/processExplorer.contribution.js";

// Merge Editor
import "@vswork/workbench/contrib/mergeEditor/browser/mergeEditor.contribution.js";

// Multi Diff Editor
import "@vswork/workbench/contrib/multiDiffEditor/browser/multiDiffEditor.contribution.js";

// Commands
import "@vswork/workbench/contrib/commands/common/commands.contribution.js";

// Comments
import "@vswork/workbench/contrib/comments/browser/comments.contribution.js";

// URL Support
import "@vswork/workbench/contrib/url/browser/url.contribution.js";

// Webview
import "@vswork/workbench/contrib/webview/browser/webview.contribution.js";
import "@vswork/workbench/contrib/webviewPanel/browser/webviewPanel.contribution.js";
import "@vswork/workbench/contrib/webviewView/browser/webviewView.contribution.js";
import "@vswork/workbench/contrib/customEditor/browser/customEditor.contribution.js";

// Media Preview
import "@vswork/workbench/contrib/mediaPreview/browser/mediaPreview.contribution.js";

// External Uri Opener
import "@vswork/workbench/contrib/externalUriOpener/common/externalUriOpener.contribution.js";

// Extensions Management
import { IExtensionsWorkbenchService } from "@vswork/workbench/contrib/extensions/common/extensions.js";
import { ExtensionsWorkbenchService } from "@vswork/workbench/contrib/extensions/browser/extensionsWorkbenchService.js";
import { IExtensionRecommendationNotificationService } from "@vswork/platform/extensionRecommendations/common/extensionRecommendations.js";
import { NullExtensionRecommendationNotificationService } from "./services/extensionRecommendations/common/extensionRecommendationNotificationService.js";
import { IExtensionRecommendationsService } from "@vswork/workbench/services/extensionRecommendations/common/extensionRecommendations.js";
import { NullExtensionRecommendationsService } from "./services/extensionRecommendations/common/extensionRecommendationsService.js";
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
registerSingleton(
  IExtensionRecommendationsService,
  NullExtensionRecommendationsService,
  InstantiationType.Delayed,
);

// Output View
import "@vswork/workbench/contrib/output/browser/output.contribution.js";
import "@vswork/workbench/contrib/output/browser/outputView.js";

// Terminal
import "@vswork/workbench/contrib/terminal/terminal.all.js";

// External terminal
import "@vswork/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js";

// Relauncher
import "@vswork/workbench/contrib/relauncher/browser/relauncher.contribution.js";

// Tasks
import "@vswork/workbench/contrib/tasks/browser/task.contribution.js";

// Remote
import "@vswork/workbench/contrib/remote/common/remote.contribution.js";
import "@vswork/workbench/contrib/remote/browser/remote.contribution.js";

// Emmet
import "@vswork/workbench/contrib/emmet/browser/emmet.contribution.js";

// CodeEditor Contributions
import "@vswork/workbench/contrib/codeEditor/browser/codeEditor.contribution.js";

// Markdown
import "@vswork/workbench/contrib/markdown/browser/markdown.contribution.js";

// Keybindings Contributions
import "@vswork/workbench/contrib/keybindings/browser/keybindings.contribution.js";

// Snippets
import "@vswork/workbench/contrib/snippets/browser/snippets.service.contribution.js";

// Formatter Help
import "@vswork/workbench/contrib/format/browser/format.contribution.js";

// Folding
import "@vswork/workbench/contrib/folding/browser/folding.contribution.js";

// Limit Indicator
import "@vswork/workbench/contrib/limitIndicator/browser/limitIndicator.contribution.js";

// Inlay Hint Accessibility
import "@vswork/workbench/contrib/inlayHints/browser/inlayHintsAccessibilty.js";

// Themes
import "@vswork/workbench/contrib/themes/browser/themes.contribution.js";

// Update
import "@vswork/workbench/contrib/update/browser/update.contribution.js";

// Welcome
import "@vswork/workbench/contrib/welcomeViews/common/viewsWelcome.contribution.js";
import "@vswork/workbench/contrib/welcomeViews/common/newFile.contribution.js";

// Call Hierarchy
import "@vswork/workbench/contrib/callHierarchy/browser/callHierarchy.contribution.js";

// Type Hierarchy
import "@vswork/workbench/contrib/typeHierarchy/browser/typeHierarchy.contribution.js";

// Outline
import "@vswork/workbench/services/outline/browser/outlineService.js";
import "@vswork/workbench/contrib/codeEditor/browser/outline/documentSymbolsOutline.js";
// Language Detection
import "@vswork/workbench/contrib/languageDetection/browser/languageDetection.contribution.js";

// Authentication
import "@vswork/workbench/contrib/authentication/browser/authentication.contribution.js";

// User Data Profiles
import "@vswork/workbench/contrib/userDataProfile/browser/userDataProfile.contribution.js";

// Continue Edit Session
import "@vswork/workbench/contrib/editSessions/browser/editSessions.contribution.js";

// Remote Coding Agents
import "@vswork/workbench/contrib/remoteCodingAgents/browser/remoteCodingAgents.contribution.js";

// Code Actions
import "@vswork/workbench/contrib/codeActions/browser/codeActions.contribution.js";

// Timeline
import "@vswork/workbench/contrib/timeline/browser/timeline.service.contribution.js";

// Local History
import "@vswork/workbench/contrib/localHistory/browser/localHistory.contribution.js";

// Workspace
import "@vswork/workbench/contrib/workspace/browser/workspace.contribution.js";

// Workspaces
import "@vswork/workbench/contrib/workspaces/browser/workspaces.contribution.js";

// List
import "@vswork/workbench/contrib/list/browser/list.contribution.js";

// Accessibility Signals
import "@vswork/workbench/contrib/accessibilitySignals/browser/accessibilitySignal.contribution.js";

// Accessibility
import "@vswork/workbench/contrib/accessibility/browser/accessibility.contribution.js";

// Share
import "@vswork/workbench/contrib/share/browser/share.contribution.js";

// Synchronized Scrolling
import "@vswork/workbench/contrib/scrollLocking/browser/scrollLocking.contribution.js";

// Inline Completions
import "@vswork/workbench/contrib/inlineCompletions/browser/inlineCompletions.contribution.js";

// Drop or paste into
import "@vswork/workbench/contrib/dropOrPasteInto/browser/dropOrPasteInto.contribution.js";

// Edit Telemetry
import "@vswork/workbench/contrib/editTelemetry/browser/editTelemetry.contribution.js";

// AI Tool Usage
import "@vswork/workbench/contrib/aiToolUsage/browser/aiToolUsage.contribution.js";

// Opener
import "@vswork/workbench/contrib/opener/browser/opener.contribution.js";

//#endregion

//#region --- sessions contributions

import "./browser/paneCompositePartService.js";
import "./browser/parts/editorParts.js";
import "./browser/parts/sessionsParts.js";
import "./browser/parts/sessionsPartContent.registration.js";
import "./browser/parts/customViewGridParts.js";
import "./services/sessions/browser/sessionsWindowUsageService.js";
import "./services/sessions/browser/sessionsServices.registration.js";
import "./services/workspaceFolderLabel/browser/workspaceFolderLabelService.registration.js";
import "./services/mcp/browser/mcpWorkspaceInstallTargetService.js";
import "./services/customView/browser/customViewService.registration.js";
import "./services/activity/common/sessionActivityBarActivityService.registration.js";
import "./browser/parts/menubar.contribution.js";
import "./browser/layoutActions.js";

import "./contrib/accountMenu/browser/account.contribution.js";
import "./contrib/aiCustomizationTreeView/browser/aiCustomizationTreeView.contribution.js";
import "./contrib/chat/browser/chat.desktop.contribution.js";
import "./contrib/chat/browser/chat.contribution.js";
import "./contrib/chat/browser/chatFolders.contribution.js";
import "./contrib/chat/browser/sharedChatInputComposer.contribution.js";
import "./contrib/chat/browser/requestOriginProvider.contribution.js";
import "./contrib/chat/browser/sideChatProvider.contribution.js";
import "./contrib/chat/browser/sideChatPane.contribution.js";
import "./contrib/chat/browser/newSideChatAction.js";
import "./contrib/chat/browser/sideChatActivityBar.contribution.js";
import "./browser/notificationsActivityBar.contribution.js";
import "./contrib/chatWindow/browser/chatWindow.contribution.js";
import "./contrib/sessionComparison/browser/sessionComparison.contribution.js";
import "./contrib/chat/browser/customizationsDebugLog.contribution.js";
import "./contrib/sessions/browser/sessions.contribution.js";
import "@vswork/workbench/contrib/sessions/browser/workspaceEditor/sessionWorkspaceEditor.contribution.js";
import "./contrib/canvases/browser/pinnedCanvases.contribution.js";
import "./contrib/sessions/browser/customizationsToolbar.contribution.js";
import "./contrib/customizationsPanel/browser/customizationsPanel.contribution.js";
import "./contrib/changes/browser/changes.contribution.js";
import "./contrib/changes/browser/changesRepositoryPicker.contribution.js";
import "./contrib/sessionObserver/browser/sessionObserver.contribution.js";
import "./contrib/codeReview/browser/codeReview.contributions.js";
import "./contrib/files/browser/files.contribution.js";
import "./contrib/github/browser/github.contribution.js";
import "./contrib/applyCommitsToParentRepo/browser/applyChangesToParentRepo.js";
import "./contrib/fileTreeView/browser/fileTreeView.contribution.js"; // view registration disabled; filesystem provider still needed
import "./contrib/configuration/browser/configuration.contribution.js";
import "./contrib/editor/browser/editor.contribution.js";
import "./contrib/extensions/browser/extensions.contribution.js";

import "./contrib/terminal/browser/sessionsTerminalContribution.js";
import "./contrib/chatDebug/browser/chatDebug.contribution.js";
import "./contrib/workspace/browser/workspace.contribution.js";
import "./contrib/aquarium/browser/aquarium.contribution.js";
import "./contrib/policyBlocked/browser/policyBlocked.contribution.js";
import "@vswork/workbench/services/policies/browser/managedSettingsUpdate.contribution.js";
import "./contrib/automations/browser/automations.contribution.js";
import "./contrib/automations/browser/automations.desktop.contribution.js";
import "./contrib/canvases/browser/windowCanvases.contribution.js";
import "./contrib/customViewTest/browser/customViewTest.contribution.js";

// Onboarding: the engine + spotlight presentation (from the workbench layer) and
// the Agents window scenario data.
import "@vswork/workbench/contrib/onboarding/browser/onboarding.contribution.js";
import "@vswork/workbench/contrib/chat/browser/onboarding/modelPickerTryout.contribution.js";
import "@vswork/workbench/contrib/chat/browser/onboarding/agentsWindowTryouts.contribution.js";
import "@vswork/workbench/contrib/codeEditor/browser/diffEditorTryout.contribution.js";
import "./contrib/onboardingTours/browser/onboardingTours.contribution.js";
import "./contrib/getStarted/browser/getStarted.contribution.js";
import "./contrib/worktreeSuggestion/browser/worktreeSuggestion.contribution.js";

//#endregion
