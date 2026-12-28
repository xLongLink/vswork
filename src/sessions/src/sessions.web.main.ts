/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// #######################################################################
// ###                                                                 ###
// ### !!! PLEASE ADD COMMON IMPORTS INTO SESSIONS.COMMON.MAIN.TS !!!  ###
// ###                                                                 ###
// #######################################################################

//#region --- sessions common

import "./sessions.common.main.js";

//#endregion

//#region --- workbench parts

// Agents window uses a phone-aware dialog handler (bottom sheets on phone)
// in place of the standard web dialog handler.
import "./browser/parts/dialogs/mobileDialog.web.contribution.js";

//#endregion

//#region --- sessions (web main) — sessions-specific web bootstrap

import "./browser/web.main.js";

// Per-session layout controller. The web bundle serves both the web desktop and
// the web phone layouts; the layout contribution registers the correct one at runtime.
import "./contrib/layout/browser/sessions.layout.contribution.js";

//#endregion

//#region --- workbench services (browser equivalents of the electron services)

import "@vswork/workbench/services/integrity/browser/integrityService.js";
import "@vswork/workbench/services/search/browser/searchService.js";
import "@vswork/workbench/services/textfile/browser/browserTextFileService.js";
import "@vswork/workbench/services/keybinding/browser/keyboardLayoutService.js";
import "@vswork/workbench/services/extensions/browser/extensionService.js";
import "@vswork/workbench/services/extensions/browser/extensionLockService.js";
import "@vswork/workbench/services/extensionManagement/browser/extensionsProfileScannerService.js";
import "@vswork/workbench/services/extensions/browser/extensionsScannerService.js";
import "@vswork/workbench/services/extensionManagement/browser/webExtensionsScannerService.js";
import "@vswork/workbench/services/extensionManagement/common/extensionManagementServerService.js";
import "@vswork/workbench/services/mcp/browser/mcpWorkbenchManagementService.js";
import "@vswork/workbench/services/extensionManagement/browser/extensionGalleryManifestService.js";
import "@vswork/workbench/services/telemetry/browser/telemetryService.js";
import "@vswork/workbench/services/url/browser/urlService.js";
import "@vswork/workbench/services/update/browser/updateService.js";
import "@vswork/workbench/services/workspaces/browser/workspacesService.js";
import "@vswork/workbench/services/workspaces/browser/workspaceEditingService.js";
import "@vswork/workbench/services/dialogs/browser/fileDialogService.js";
import "@vswork/workbench/services/host/browser/browserHostService.js";
import "@vswork/platform/meteredConnection/browser/meteredConnectionService.js";
import "@vswork/workbench/services/lifecycle/browser/lifecycleService.js";
import "@vswork/workbench/services/clipboard/browser/clipboardService.js";
import "@vswork/workbench/services/localization/browser/localeService.js";
import "@vswork/workbench/services/path/browser/pathService.js";
import "@vswork/workbench/services/themes/browser/browserHostColorSchemeService.js";
import "@vswork/workbench/services/encryption/browser/encryptionService.js";
import "@vswork/workbench/services/imageResize/browser/imageResizeService.js";
import "@vswork/workbench/services/secrets/browser/secretStorageService.js";
import "@vswork/workbench/services/workingCopy/browser/workingCopyBackupService.js";
import "@vswork/workbench/services/tunnel/browser/tunnelService.js";
import "@vswork/workbench/services/files/browser/elevatedFileService.js";
import "@vswork/workbench/services/workingCopy/browser/workingCopyHistoryService.js";
import "@vswork/workbench/services/userDataSync/browser/webUserDataSyncEnablementService.js";
import "@vswork/workbench/services/userDataProfile/browser/userDataProfileStorageService.js";
import "@vswork/workbench/services/configurationResolver/browser/configurationResolverService.js";
import "@vswork/platform/extensionResourceLoader/browser/extensionResourceLoaderService.js";
import "@vswork/workbench/services/auxiliaryWindow/browser/auxiliaryWindowService.js";
import "@vswork/workbench/services/power/browser/powerService.js";
import "@vswork/workbench/services/localTranscription/browser/localTranscriptionService.js";
import "@vswork/platform/sandbox/browser/sandboxHelperService.js";
import "@vswork/platform/remoteTunnel/browser/remoteTunnelService.js";

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { IAccessibilityService } from "@vswork/platform/accessibility/common/accessibility.js";
import { IContextMenuService } from "@vswork/platform/contextview/browser/contextView.js";
import { ContextMenuService } from "@vswork/platform/contextview/browser/contextMenuService.js";
import { IExtensionTipsService } from "@vswork/platform/extensionManagement/common/extensionManagement.js";
import { ExtensionTipsService } from "@vswork/platform/extensionManagement/common/extensionTipsService.js";
import { IWorkbenchExtensionManagementService } from "@vswork/workbench/services/extensionManagement/common/extensionManagement.js";
import { ExtensionManagementService } from "@vswork/workbench/services/extensionManagement/common/extensionManagementService.js";
import {
  UserDataSyncMachinesService,
  IUserDataSyncMachinesService,
} from "@vswork/platform/userDataSync/common/userDataSyncMachines.js";
import {
  IUserDataSyncStoreService,
  IUserDataSyncService,
  IUserDataAutoSyncService,
  IUserDataSyncLocalStoreService,
  IUserDataSyncResourceProviderService,
} from "@vswork/platform/userDataSync/common/userDataSync.js";
import { UserDataSyncStoreService } from "@vswork/platform/userDataSync/common/userDataSyncStoreService.js";
import { UserDataSyncLocalStoreService } from "@vswork/platform/userDataSync/common/userDataSyncLocalStoreService.js";
import { UserDataSyncService } from "@vswork/platform/userDataSync/common/userDataSyncService.js";
import {
  IUserDataSyncAccountService,
  UserDataSyncAccountService,
} from "@vswork/platform/userDataSync/common/userDataSyncAccount.js";
import { UserDataAutoSyncService } from "@vswork/platform/userDataSync/common/userDataAutoSyncService.js";
import { AccessibilityService } from "@vswork/platform/accessibility/browser/accessibilityService.js";
import { ICustomEndpointTelemetryService } from "@vswork/platform/telemetry/common/telemetry.js";
import { NullEndpointTelemetryService } from "@vswork/platform/telemetry/common/telemetryUtils.js";
import "./services/title/browser/titleService.js";
import {
  ITimerService,
  TimerService,
} from "@vswork/workbench/services/timer/browser/timerService.js";
import {
  IDiagnosticsService,
  NullDiagnosticsService,
} from "@vswork/platform/diagnostics/common/diagnostics.js";
import { ILanguagePackService } from "@vswork/platform/languagePacks/common/languagePacks.js";
import { WebLanguagePacksService } from "@vswork/platform/languagePacks/browser/languagePacks.js";
import {
  IWebContentExtractorService,
  NullWebContentExtractorService,
  ISharedWebContentExtractorService,
  NullSharedWebContentExtractorService,
} from "@vswork/platform/webContentExtractor/common/webContentExtractor.js";
import { IMcpGalleryManifestService } from "@vswork/platform/mcp/common/mcpGalleryManifest.js";
import { WorkbenchMcpGalleryManifestService } from "@vswork/workbench/services/mcp/browser/mcpGalleryManifestService.js";
import { UserDataSyncResourceProviderService } from "@vswork/platform/userDataSync/common/userDataSyncResourceProvider.js";
import "@vswork/agents/browser/agentHostEnablementService.js";

registerSingleton(
  IWorkbenchExtensionManagementService,
  ExtensionManagementService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAccessibilityService,
  AccessibilityService,
  InstantiationType.Delayed,
);
registerSingleton(
  IContextMenuService,
  ContextMenuService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncStoreService,
  UserDataSyncStoreService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncMachinesService,
  UserDataSyncMachinesService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncLocalStoreService,
  UserDataSyncLocalStoreService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncAccountService,
  UserDataSyncAccountService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncService,
  UserDataSyncService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataSyncResourceProviderService,
  UserDataSyncResourceProviderService,
  InstantiationType.Delayed,
);
registerSingleton(
  IUserDataAutoSyncService,
  UserDataAutoSyncService,
  InstantiationType.Eager,
);
registerSingleton(
  IExtensionTipsService,
  ExtensionTipsService,
  InstantiationType.Delayed,
);
registerSingleton(ITimerService, TimerService, InstantiationType.Delayed);
registerSingleton(
  ICustomEndpointTelemetryService,
  NullEndpointTelemetryService,
  InstantiationType.Delayed,
);
registerSingleton(
  IDiagnosticsService,
  NullDiagnosticsService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguagePackService,
  WebLanguagePacksService,
  InstantiationType.Delayed,
);
registerSingleton(
  IWebContentExtractorService,
  NullWebContentExtractorService,
  InstantiationType.Delayed,
);
registerSingleton(
  ISharedWebContentExtractorService,
  NullSharedWebContentExtractorService,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpGalleryManifestService,
  WorkbenchMcpGalleryManifestService,
  InstantiationType.Delayed,
);

//#endregion

//#region --- workbench contributions (browser versions)

import "@vswork/workbench/contrib/logs/browser/logs.contribution.js";
import "@vswork/workbench/contrib/localization/browser/localization.contribution.js";
import "@vswork/workbench/contrib/performance/browser/performance.web.contribution.js";
import "@vswork/workbench/contrib/preferences/browser/keyboardLayoutPicker.js";
import "@vswork/workbench/contrib/debug/browser/extensionHostDebugService.js";
import "@vswork/workbench/contrib/welcomeBanner/browser/welcomeBanner.contribution.js";

import "./contrib/sessionPorts/browser/sessionPorts.contribution.js";

// TODO: support agent feedback in web
import "./contrib/agentFeedback/browser/nullAgentFeedbackService.contribution.js";
import "@vswork/workbench/contrib/webview/browser/webview.web.contribution.js";
import "@vswork/workbench/contrib/extensions/browser/extensions.web.contribution.js";
import "@vswork/workbench/contrib/terminal/browser/terminal.web.contribution.js";
import "@vswork/workbench/contrib/externalTerminal/browser/externalTerminal.contribution.js";
import "@vswork/workbench/contrib/terminal/browser/terminalInstanceService.js";
import "@vswork/workbench/contrib/tasks/browser/taskService.js";
import "@vswork/workbench/contrib/tags/browser/workspaceTagsService.js";
import "@vswork/workbench/contrib/issue/browser/issue.contribution.js";
import "@vswork/workbench/contrib/surveys/browser/survey.contribution.js";
import "@vswork/workbench/contrib/splash/browser/splash.contribution.js";
import "@vswork/workbench/contrib/remote/browser/remoteStartEntry.contribution.js";
import "@vswork/workbench/contrib/processExplorer/browser/processExplorer.web.contribution.js";
import "@vswork/workbench/contrib/browserView/browser/browserView.contribution.js";
import "./browser/sessions.web.contribution.js";
// Agents web links: /agents/cloud, /agents/env/<id> and /agents/tunnel/<name>, with an optional session

//#endregion
