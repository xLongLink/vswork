/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { IPager } from '@vswork/core/common/paging.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize2 } from '@vswork/core/nls.js';
import { MenuId } from '@vswork/platform/actions/common/actions.js';
import { RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { ExtensionGalleryManifestStatus } from '@vswork/platform/extensionManagement/common/extensionGalleryManifest.js';
import {
    IDeprecationInfo,
    IExtensionBlockingInfo,
    IExtensionIdentifier,
    IExtensionInfo,
    IExtensionQueryOptions,
    IGalleryExtension,
    ILocalExtension,
    InstallExtensionResult,
    InstallOptions,
    IQueryOptions
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { areSameExtensions } from '@vswork/platform/extensionManagement/common/extensionManagementUtil.js';
import { ExtensionType, IExtensionManifest } from '@vswork/platform/extensions/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { Severity } from '@vswork/platform/notification/common/notification.js';
import { ProgressLocation } from '@vswork/platform/progress/common/progress.js';

import { IView, IViewPaneContainer } from '../../../common/views.js';
import {
    EnablementState,
    IExtensionManagementServer,
    IResourceExtension
} from '../../../services/extensionManagement/common/extensionManagement.js';
import { IExtensionsStatus as IExtensionRuntimeStatus } from '../../../services/extensions/common/extensions.js';
import { IExtensionEditorOptions } from './extensionsInput.js';

export const VIEWLET_ID = 'workbench.view.extensions';
export const EXTENSIONS_CATEGORY = localize2('extensions', 'Extensions');

export interface IExtensionsViewPaneContainer extends IViewPaneContainer {
    readonly searchValue: string | undefined;
    search(text: string): void;
    refresh(): Promise<void>;
}

export interface IWorkspaceRecommendedExtensionsView extends IView {
    installWorkspaceRecommendations(): Promise<void>;
}

export const enum ExtensionState {
    Installing,
    Installed,
    Uninstalling,
    Uninstalled
}

export const enum ExtensionRuntimeActionType {
    ReloadWindow = 'reloadWindow',
    RestartExtensions = 'restartExtensions',
    DownloadUpdate = 'downloadUpdate',
    ApplyUpdate = 'applyUpdate',
    QuitAndInstall = 'quitAndInstall'
}

export type ExtensionRuntimeState = { action: ExtensionRuntimeActionType; reason: string };

export interface IExtension {
    readonly type: ExtensionType;
    readonly isBuiltin: boolean;
    readonly isWorkspaceScoped: boolean;
    readonly state: ExtensionState;
    readonly name: string;
    readonly displayName: string;
    readonly identifier: IExtensionIdentifier;
    readonly publisher: string;
    readonly publisherDisplayName: string;
    readonly publisherUrl?: URI;
    readonly publisherDomain?: { link: string; verified: boolean };
    readonly publisherSponsorLink?: URI;
    readonly pinned: boolean;
    readonly version: string;
    readonly private: boolean;
    readonly latestVersion: string;
    readonly preRelease: boolean;
    readonly isPreReleaseVersion: boolean;
    readonly hasPreReleaseVersion: boolean;
    readonly hasReleaseVersion: boolean;
    readonly description: string;
    readonly url?: string;
    readonly repository?: string;
    readonly supportUrl?: string;
    readonly iconUrl?: string;
    readonly iconUrlFallback?: string;
    readonly licenseUrl?: string;
    readonly installCount?: number;
    readonly rating?: number;
    readonly ratingCount?: number;
    readonly ratingUrl?: string;
    readonly outdated: boolean;
    readonly outdatedTargetPlatform: boolean;
    readonly runtimeState: ExtensionRuntimeState | undefined;
    readonly enablementState: EnablementState;
    readonly tags: readonly string[];
    readonly categories: readonly string[];
    readonly dependencies: string[];
    readonly extensionPack: string[];
    readonly telemetryData: Record<string, unknown>;
    readonly preview: boolean;
    getManifest(token: CancellationToken): Promise<IExtensionManifest | null>;
    hasReadme(): boolean;
    getReadme(token: CancellationToken): Promise<string>;
    hasChangelog(): boolean;
    getChangelog(token: CancellationToken): Promise<string>;
    readonly server?: IExtensionManagementServer;
    readonly local?: ILocalExtension;
    gallery?: IGalleryExtension;
    readonly resourceExtension?: IResourceExtension;
    readonly isMalicious: boolean | undefined;
    readonly maliciousInfoLink: string | undefined;
    readonly blockingInfo: IExtensionBlockingInfo | undefined;
    readonly installedBlockingInfo: IExtensionBlockingInfo | undefined;
    readonly deprecationInfo?: IDeprecationInfo;
    readonly missingFromGallery?: boolean;
}

export const IExtensionsWorkbenchService = createDecorator<IExtensionsWorkbenchService>('extensionsWorkbenchService');

export interface InstallExtensionOptions extends InstallOptions {
    version?: string;
    justification?: string | { reason: string; action: string };
    enable?: boolean;
    installEverywhere?: boolean;
}

export interface IExtensionsNotification {
    readonly message: string | IMarkdownString;
    readonly severity: Severity;
    readonly extensions: IExtension[];
    readonly query?: string;
    readonly action?: { readonly label: string; run(): void };
    dismiss?(): void;
}

export interface IExtensionsWorkbenchService {
    readonly _serviceBrand: undefined;
    readonly onChange: Event<IExtension | undefined>;
    readonly onReset: Event<void>;
    readonly local: IExtension[];
    readonly installed: IExtension[];
    readonly outdated: IExtension[];
    readonly whenInitialized: Promise<void>;
    queryLocal(server?: IExtensionManagementServer): Promise<IExtension[]>;
    queryGallery(token: CancellationToken): Promise<IPager<IExtension>>;
    queryGallery(options: IQueryOptions, token: CancellationToken): Promise<IPager<IExtension>>;
    getExtensions(extensionInfos: IExtensionInfo[], token: CancellationToken): Promise<IExtension[]>;
    getExtensions(
        extensionInfos: IExtensionInfo[],
        options: IExtensionQueryOptions,
        token: CancellationToken
    ): Promise<IExtension[]>;
    getResourceExtensions(locations: URI[], isWorkspaceScoped: boolean): Promise<IExtension[]>;
    canInstall(extension: IExtension): Promise<true | IMarkdownString>;
    install(
        id: string,
        installOptions?: InstallExtensionOptions,
        progressLocation?: ProgressLocation | string
    ): Promise<IExtension>;
    install(
        vsix: URI,
        installOptions?: InstallExtensionOptions,
        progressLocation?: ProgressLocation | string
    ): Promise<IExtension>;
    install(
        extension: IExtension,
        installOptions?: InstallExtensionOptions,
        progressLocation?: ProgressLocation | string
    ): Promise<IExtension>;
    installInServer(
        extension: IExtension,
        server: IExtensionManagementServer,
        installOptions?: InstallOptions
    ): Promise<void>;
    downloadVSIX(extension: string, versionKind: 'prerelease' | 'release' | 'any'): Promise<void>;
    uninstall(extension: IExtension): Promise<void>;
    togglePreRelease(extension: IExtension): Promise<void>;
    canSetLanguage(extension: IExtension): boolean;
    setLanguage(extension: IExtension): Promise<void>;
    setEnablement(extensions: IExtension | IExtension[], enablementState: EnablementState): Promise<void>;
    isAutoUpdateEnabledFor(extensionOrPublisher: IExtension | string): boolean;
    updateAutoUpdateEnablementFor(extensionOrPublisher: IExtension | string, enable: boolean): Promise<void>;
    shouldRequireConsentToUpdate(extension: IExtension): Promise<string | undefined>;
    updateAutoUpdateForAllExtensions(value: boolean): Promise<void>;
    open(extension: IExtension | string, options?: IExtensionEditorOptions): Promise<void>;
    openSearch(searchValue: string, focus?: boolean): Promise<void>;
    getAutoUpdateValue(): AutoUpdateConfigurationValue;
    isAutoUpdateDelayed(extension: IExtension): boolean;
    getAutoUpdateDelayRemaining(extension: IExtension): number;
    getAutoUpdateDelay(): number;
    checkForUpdates(): Promise<void>;
    getExtensionRuntimeStatus(extension: IExtension): IExtensionRuntimeStatus | undefined;
    updateAll(): Promise<InstallExtensionResult[]>;
    updateRunningExtensions(message?: string): Promise<void>;

    readonly onDidChangeExtensionsNotification: Event<IExtensionsNotification | undefined>;
    getExtensionsNotification(): IExtensionsNotification | undefined;

    // Sync APIs
    isExtensionIgnoredToSync(extension: IExtension): boolean;
    toggleExtensionIgnoredToSync(extension: IExtension): Promise<void>;
    toggleApplyExtensionToAllProfiles(extension: IExtension): Promise<void>;
}

export const ExtensionEditorTab = {
    Readme: 'readme',
    Features: 'features',
    Changelog: 'changelog',
    Dependencies: 'dependencies',
    ExtensionPack: 'extensionPack'
} as const;
export type ExtensionEditorTab = (typeof ExtensionEditorTab)[keyof typeof ExtensionEditorTab];

export const ConfigurationKey = 'extensions';
export const AutoUpdateConfigurationKey = 'extensions.autoUpdate';
export const AutoUpdateDelayConfigurationKey = 'extensions.autoUpdateDelay';
export const AutoCheckUpdatesConfigurationKey = 'extensions.autoCheckUpdates';
export const CloseExtensionDetailsOnViewChangeKey = 'extensions.closeExtensionDetailsOnViewChange';
export const AutoRestartConfigurationKey = 'extensions.autoRestart';

export type AutoUpdateConfigurationValue = 'on' | 'off';

export interface IExtensionsConfiguration {
    autoUpdate: AutoUpdateConfigurationValue;
    autoUpdateDelay: number;
    autoCheckUpdates: boolean;
    ignoreRecommendations: boolean;
    closeExtensionDetailsOnViewChange: boolean;
}

export interface IExtensionContainer extends IDisposable {
    extension: IExtension | null;
    updateWhenCounterExtensionChanges?: boolean;
    update(): void;
}

export interface IExtensionsViewState {
    readonly onFocus: Event<IExtension>;
    readonly onBlur: Event<IExtension>;
    filters: { featureId?: string };
}

export class ExtensionContainers extends Disposable {
    constructor(
        private readonly containers: IExtensionContainer[],
        @IExtensionsWorkbenchService
        extensionsWorkbenchService: IExtensionsWorkbenchService
    ) {
        super();
        this._register(extensionsWorkbenchService.onChange((extension) => this.update(extension)));
    }

    set extension(extension: IExtension) {
        this.containers.forEach((c) => (c.extension = extension));
    }

    private update(extension: IExtension | undefined): void {
        for (const container of this.containers) {
            if (extension && container.extension) {
                if (areSameExtensions(container.extension.identifier, extension.identifier)) {
                    if (
                        container.extension.server &&
                        extension.server &&
                        container.extension.server !== extension.server
                    ) {
                        if (container.updateWhenCounterExtensionChanges) {
                            container.update();
                        }
                    } else {
                        container.extension = extension;
                    }
                }
            } else {
                container.update();
            }
        }
    }
}

export const WORKSPACE_RECOMMENDATIONS_VIEW_ID = 'workbench.views.extensions.workspaceRecommendations';
export const OUTDATED_EXTENSIONS_VIEW_ID = 'workbench.views.extensions.searchOutdated';
export const TOGGLE_IGNORE_EXTENSION_ACTION_ID = 'workbench.extensions.action.toggleIgnoreExtension';
export const SELECT_INSTALL_VSIX_EXTENSION_COMMAND_ID = 'workbench.extensions.action.installVSIX';
export const INSTALL_EXTENSION_FROM_VSIX_COMMAND_ID = 'workbench.extensions.command.installFromVSIX';

export const LIST_WORKSPACE_UNSUPPORTED_EXTENSIONS_COMMAND_ID =
    'workbench.extensions.action.listWorkspaceUnsupportedExtensions';

// Context Keys
export const DefaultViewsContext = new RawContextKey<boolean>('defaultExtensionViews', true);
export const HasOutdatedExtensionsContext = new RawContextKey<boolean>('hasOutdatedExtensions', false);
export const CONTEXT_HAS_GALLERY = new RawContextKey<boolean>('hasGallery', false);
export const CONTEXT_EXTENSIONS_GALLERY_STATUS = new RawContextKey<string>(
    'extensionsGalleryStatus',
    ExtensionGalleryManifestStatus.Unavailable
);
export const ExtensionResultsListFocused = new RawContextKey<boolean>('extensionResultListFocused ', true);
export const SearchMcpServersContext = new RawContextKey<boolean>('searchMcpServers', false);
export const SearchAgentPluginsContext = new RawContextKey<boolean>('searchAgentPlugins', false);

// Context Menu Groups
export const THEME_ACTIONS_GROUP = '_theme_';
export const INSTALL_ACTIONS_GROUP = '0_install';
export const UPDATE_ACTIONS_GROUP = '0_update';

export const extensionsSearchActionsMenu = new MenuId('extensionsSearchActionsMenu');
export const extensionsFilterSubMenu = new MenuId('extensionsFilterSubMenu');

export interface IExtensionArg {
    id: string;
    version: string;
    location: URI | undefined;
    galleryLink: string | undefined;
}
