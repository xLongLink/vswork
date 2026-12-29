/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { setFullscreen } from '@vswork/core/browser/browser.js';
import { domContentLoaded } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { safeStringify } from '@vswork/core/common/objects.js';
import { isCI, isMacintosh, isTahoeOrNewer } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import {
    BrowserResourceService,
    IBrowserResourceService
} from '@vswork/platform/files/browser/browserResourceService.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import { ElectronIPCMainProcessService } from '@vswork/platform/ipc/electron-browser/mainProcessService.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILoggerService, ILogService, LogLevel } from '@vswork/platform/log/common/log.js';
import { LoggerChannelClient } from '@vswork/platform/log/common/logIpc.js';
import {
    IFileManagedSettingsService,
    IManagedSettingsService,
    INativeManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { FileManagedSettingsChannelClient } from '@vswork/platform/policy/common/fileManagedSettingsIpc.js';
import { MultiplexPolicyService } from '@vswork/platform/policy/common/multiplexPolicyService.js';
import { NativeManagedSettingsChannelClient } from '@vswork/platform/policy/common/nativeManagedSettingsIpc.js';
import { IPolicyService } from '@vswork/platform/policy/common/policy.js';
import { PolicyChannelClient } from '@vswork/platform/policy/common/policyIpc.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { BrowserSocketFactory } from '@vswork/platform/remote/browser/browserSocketFactory.js';
import {
    IRemoteAuthorityResolverService,
    RemoteConnectionType
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import {
    IRemoteSocketFactoryService,
    RemoteSocketFactoryService
} from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import {
    createBrowserResourceUriProvider,
    ElectronRemoteResourceLoader
} from '@vswork/platform/remote/electron-browser/electronRemoteResourceLoader.js';
import { RemoteAuthorityResolverService } from '@vswork/platform/remote/electron-browser/remoteAuthorityResolverService.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import { IUserDataProfilesService, reviveProfile } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { UserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfileIpc.js';
import { INativeWindowConfiguration, IWindowsConfiguration } from '@vswork/platform/window/common/window.js';
import { applyZoom } from '@vswork/platform/window/electron-browser/window.js';
import { ICanonicalUriService } from '@vswork/platform/workspace/common/canonicalUri.js';
import {
    IAnyWorkspaceIdentifier,
    isSingleFolderWorkspaceIdentifier,
    isWorkspaceIdentifier,
    IWorkspaceContextService,
    reviveIdentifier,
    toWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import { Workbench } from '../browser/workbench.js';
import { DefaultAccountService } from '../services/accounts/browser/defaultAccount.js';
import { WorkspaceService } from '../services/configuration/browser/configurationService.js';
import { IWorkbenchConfigurationService } from '../services/configuration/common/configuration.js';
import { ConfigurationCache } from '../services/configuration/common/configurationCache.js';
import {
    INativeWorkbenchEnvironmentService,
    NativeWorkbenchEnvironmentService
} from '../services/environment/electron-browser/environmentService.js';
import { DiskFileSystemProvider } from '../services/files/electron-browser/diskFileSystemProvider.js';
import {
    INativeKeyboardLayoutService,
    NativeKeyboardLayoutService
} from '../services/keybinding/electron-browser/nativeKeyboardLayoutService.js';
import { NativeLogService } from '../services/log/electron-browser/logService.js';
import { AccountPolicyService, IAccountPolicyGateService } from '../services/policies/common/accountPolicyService.js';
import { IRemoteAgentService } from '../services/remote/common/remoteAgentService.js';
import { RemoteFileSystemProviderClient } from '../services/remote/common/remoteFileSystemProviderClient.js';
import { RemoteAgentService } from '../services/remote/electron-browser/remoteAgentService.js';
import { SharedProcessService } from '../services/sharedProcess/electron-browser/sharedProcessService.js';
import { NativeWorkbenchStorageService } from '../services/storage/electron-browser/storageService.js';
import { IUserDataProfileService } from '../services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../services/userDataProfile/common/userDataProfileService.js';
import {
    IUtilityProcessWorkerWorkbenchService,
    UtilityProcessWorkerWorkbenchService
} from '../services/utilityProcess/electron-browser/utilityProcessWorkerWorkbenchService.js';
import { CanonicalUriService } from '../services/workspaces/common/canonicalUriService.js';
import {
    WorkspaceTrustEnablementService,
    WorkspaceTrustManagementService
} from '../services/workspaces/common/workspaceTrust.js';
import { NativeWindow } from './window.js';

export class DesktopMain extends Disposable {
    constructor(private readonly configuration: INativeWindowConfiguration) {
        super();

        this.init();
    }

    private init(): void {
        // Massage configuration file URIs
        this.reviveUris();

        // Apply fullscreen early if configured
        setFullscreen(!!this.configuration.fullscreen, mainWindow);
    }

    private reviveUris() {
        // Workspace
        const workspace = reviveIdentifier(this.configuration.workspace);
        if (isWorkspaceIdentifier(workspace) || isSingleFolderWorkspaceIdentifier(workspace)) {
            this.configuration.workspace = workspace;
        }

        // Files
        const filesToWait = this.configuration.filesToWait;
        const filesToWaitPaths = filesToWait?.paths;
        for (const paths of [
            filesToWaitPaths,
            this.configuration.filesToOpenOrCreate,
            this.configuration.filesToDiff,
            this.configuration.filesToMerge
        ]) {
            if (Array.isArray(paths)) {
                for (const path of paths) {
                    if (path.fileUri) {
                        path.fileUri = URI.revive(path.fileUri);
                    }
                }
            }
        }

        if (filesToWait) {
            filesToWait.waitMarkerFileUri = URI.revive(filesToWait.waitMarkerFileUri);
        }
    }

    async open(): Promise<void> {
        // Init services and wait for DOM to be ready in parallel
        const [services] = await Promise.all([this.initServices(), domContentLoaded(mainWindow)]);

        // Apply zoom level early once we have a configuration service
        // and before the workbench is created to prevent flickering.
        // We also need to respect that zoom level can be configured per
        // workspace, so we need the resolved configuration service.
        // Finally, it is possible for the window to have a custom
        // zoom level that is not derived from settings.
        // (fixes https://github.com/microsoft/vscode/issues/187982)
        this.applyWindowZoomLevel(services.configurationService);

        // Create Workbench
        const workbench = new Workbench(
            mainWindow.document.body,
            {
                extraClasses: this.getExtraClasses(),
                resetLayout: this.configuration['disable-layout-restore'] === true
            },
            services.serviceCollection,
            services.logService
        );

        // Listeners
        this.registerListeners(workbench, services.storageService);

        // Startup
        const instantiationService = workbench.startup();

        // Window
        this._register(instantiationService.createInstance(NativeWindow));
    }

    private applyWindowZoomLevel(configurationService: IConfigurationService) {
        let zoomLevel: number;
        if (this.configuration.isCustomZoomLevel && typeof this.configuration.zoomLevel === 'number') {
            zoomLevel = this.configuration.zoomLevel;
        } else {
            const windowConfig = configurationService.getValue<IWindowsConfiguration>();
            zoomLevel = typeof windowConfig.window?.zoomLevel === 'number' ? windowConfig.window.zoomLevel : 0;
        }

        applyZoom(zoomLevel, mainWindow);
    }

    private getExtraClasses(): string[] {
        if (isMacintosh && isTahoeOrNewer(this.configuration.os.release)) {
            return ['macos-tahoe'];
        }

        return [];
    }

    private registerListeners(workbench: Workbench, storageService: NativeWorkbenchStorageService): void {
        // Workbench Lifecycle
        this._register(
            workbench.onWillShutdown((event) =>
                event.join(storageService.close(), {
                    id: 'join.closeStorage',
                    label: localize('join.closeStorage', 'Saving UI state')
                })
            )
        );
        this._register(workbench.onDidShutdown(() => this.dispose()));
    }

    private async initServices(): Promise<{
        serviceCollection: ServiceCollection;
        logService: ILogService;
        storageService: NativeWorkbenchStorageService;
        configurationService: IConfigurationService;
    }> {
        const serviceCollection = new ServiceCollection();

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.desktop.main.ts` if the service
        //       is desktop only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // Main Process
        const mainProcessService = this._register(new ElectronIPCMainProcessService(this.configuration.windowId));
        serviceCollection.set(IMainProcessService, mainProcessService);

        // Product
        const productService: IProductService = { _serviceBrand: undefined, ...product };
        serviceCollection.set(IProductService, productService);

        // Environment
        const environmentService = new NativeWorkbenchEnvironmentService(this.configuration, productService);
        serviceCollection.set(INativeWorkbenchEnvironmentService, environmentService);

        // Logger
        const loggers = this.configuration.loggers.map((loggerResource) => ({
            ...loggerResource,
            resource: URI.revive(loggerResource.resource)
        }));
        const loggerService = new LoggerChannelClient(
            this.configuration.windowId,
            this.configuration.logLevel,
            environmentService.windowLogsPath,
            loggers,
            mainProcessService.getChannel('logger')
        );
        serviceCollection.set(ILoggerService, loggerService);

        // Log
        const logService = this._register(new NativeLogService(loggerService, environmentService));
        serviceCollection.set(ILogService, logService);
        if (isCI) {
            logService.info('workbench#open()'); // marking workbench open helps to diagnose flaky integration/smoke tests
        }
        if (logService.getLevel() === LogLevel.Trace) {
            logService.trace(
                'workbench#open(): with configuration',
                safeStringify({ ...this.configuration, nls: undefined /* exclude large property */ })
            );
        }

        // Default Account
        const defaultAccountService = this._register(new DefaultAccountService(productService));
        serviceCollection.set(IDefaultAccountService, defaultAccountService);

        // Policies
        let policyService: IPolicyService;
        const policyChannel = this.configuration.policiesData
            ? this._register(
                  new PolicyChannelClient(this.configuration.policiesData, mainProcessService.getChannel('policy'))
              )
            : undefined;
        const nativeManagedSettings = this._register(
            new NativeManagedSettingsChannelClient(mainProcessService.getChannel('nativeManagedSettings'), logService)
        );
        serviceCollection.set(INativeManagedSettingsService, nativeManagedSettings);
        const fileManagedSettings = this._register(
            new FileManagedSettingsChannelClient(mainProcessService.getChannel('fileManagedSettings'))
        );
        serviceCollection.set(IFileManagedSettingsService, fileManagedSettings);
        const accountPolicy = this._register(
            new AccountPolicyService(
                logService,
                defaultAccountService,
                policyChannel,
                nativeManagedSettings,
                fileManagedSettings
            )
        );
        serviceCollection.set(IManagedSettingsService, accountPolicy);
        if (policyChannel) {
            policyService = this._register(new MultiplexPolicyService([policyChannel, accountPolicy], logService));
        } else {
            policyService = accountPolicy;
        }
        serviceCollection.set(IPolicyService, policyService);
        serviceCollection.set(IAccountPolicyGateService, accountPolicy);

        // Shared Process
        const sharedProcessService = new SharedProcessService(this.configuration.windowId, logService);
        serviceCollection.set(ISharedProcessService, sharedProcessService);

        // Utility Process Worker
        const utilityProcessWorkerWorkbenchService = new UtilityProcessWorkerWorkbenchService(
            this.configuration.windowId,
            logService,
            mainProcessService
        );
        serviceCollection.set(IUtilityProcessWorkerWorkbenchService, utilityProcessWorkerWorkbenchService);

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.desktop.main.ts` if the service
        //       is desktop only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // Sign
        const signService = ProxyChannel.toService<ISignService>(mainProcessService.getChannel('sign'));
        serviceCollection.set(ISignService, signService);

        // Files
        const fileService = this._register(new FileService(logService));
        serviceCollection.set(IFileService, fileService);

        // Remote
        const browserResourceService = this._register(
            new BrowserResourceService(createBrowserResourceUriProvider(environmentService.window.id), fileService)
        );
        serviceCollection.set(IBrowserResourceService, browserResourceService);
        const remoteAuthorityResolverService = new RemoteAuthorityResolverService(
            productService,
            this._register(
                new ElectronRemoteResourceLoader(
                    environmentService.window.id,
                    mainProcessService,
                    fileService,
                    browserResourceService
                )
            )
        );
        serviceCollection.set(IRemoteAuthorityResolverService, remoteAuthorityResolverService);

        // Local Files
        const diskFileSystemProvider = this._register(
            new DiskFileSystemProvider(
                mainProcessService,
                utilityProcessWorkerWorkbenchService,
                logService,
                loggerService
            )
        );
        fileService.registerProvider(Schemas.file, diskFileSystemProvider);

        // URI Identity
        const uriIdentityService = new UriIdentityService(fileService);
        serviceCollection.set(IUriIdentityService, uriIdentityService);

        // User Data Profiles
        const userDataProfilesService = new UserDataProfilesService(
            this.configuration.profiles.all,
            URI.revive(this.configuration.profiles.home).with({
                scheme: environmentService.userRoamingDataHome.scheme
            }),
            mainProcessService.getChannel('userDataProfiles')
        );
        serviceCollection.set(IUserDataProfilesService, userDataProfilesService);
        const userDataProfileService = new UserDataProfileService(
            reviveProfile(this.configuration.profiles.profile, userDataProfilesService.profilesHome.scheme)
        );
        serviceCollection.set(IUserDataProfileService, userDataProfileService);

        // Use FileUserDataProvider for user data to
        // enable atomic read / write operations.
        fileService.registerProvider(
            Schemas.vscodeUserData,
            this._register(
                new FileUserDataProvider(
                    Schemas.file,
                    diskFileSystemProvider,
                    Schemas.vscodeUserData,
                    userDataProfilesService,
                    uriIdentityService,
                    logService
                )
            )
        );

        // Remote Agent
        const remoteSocketFactoryService = new RemoteSocketFactoryService();
        remoteSocketFactoryService.register(RemoteConnectionType.WebSocket, new BrowserSocketFactory(null));
        serviceCollection.set(IRemoteSocketFactoryService, remoteSocketFactoryService);
        const remoteAgentService = this._register(
            new RemoteAgentService(
                remoteSocketFactoryService,
                userDataProfileService,
                environmentService,
                productService,
                remoteAuthorityResolverService,
                signService,
                logService
            )
        );
        serviceCollection.set(IRemoteAgentService, remoteAgentService);

        // Remote Files
        this._register(RemoteFileSystemProviderClient.register(remoteAgentService, fileService, logService));

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.desktop.main.ts` if the service
        //       is desktop only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        // Create services that require resolving in parallel
        const workspace = this.resolveWorkspaceIdentifier(environmentService);
        const [configurationService, storageService] = await Promise.all([
            this.createWorkspaceService(
                workspace,
                environmentService,
                userDataProfileService,
                userDataProfilesService,
                fileService,
                remoteAgentService,
                uriIdentityService,
                logService,
                policyService
            ).then((configurationService) => {
                // Workspace
                serviceCollection.set(IWorkspaceContextService, configurationService);

                // Configuration
                serviceCollection.set(IWorkbenchConfigurationService, configurationService);
                return configurationService;
            }),

            this.createStorageService(
                workspace,
                environmentService,
                userDataProfileService,
                userDataProfilesService,
                mainProcessService
            ).then((service) => {
                // Storage
                serviceCollection.set(IStorageService, service);

                return service;
            }),

            this.createKeyboardLayoutService(mainProcessService).then((service) => {
                // KeyboardLayout
                serviceCollection.set(INativeKeyboardLayoutService, service);

                return service;
            })
        ]);

        // Workspace Trust Service
        const canonicalUriService = this._register(new CanonicalUriService());
        serviceCollection.set(ICanonicalUriService, canonicalUriService);

        const workspaceTrustEnablementService = new WorkspaceTrustEnablementService(
            configurationService,
            environmentService
        );
        serviceCollection.set(IWorkspaceTrustEnablementService, workspaceTrustEnablementService);

        const workspaceTrustManagementService = new WorkspaceTrustManagementService(
            configurationService,
            remoteAuthorityResolverService,
            storageService,
            uriIdentityService,
            environmentService,
            configurationService,
            workspaceTrustEnablementService,
            fileService,
            canonicalUriService,
            logService
        );
        serviceCollection.set(IWorkspaceTrustManagementService, workspaceTrustManagementService);

        // Update workspace trust so that configuration is updated accordingly
        configurationService.updateWorkspaceTrust(workspaceTrustManagementService.isWorkspaceTrusted());
        this._register(
            workspaceTrustManagementService.onDidChangeTrust(() =>
                configurationService.updateWorkspaceTrust(workspaceTrustManagementService.isWorkspaceTrusted())
            )
        );

        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
        //
        // NOTE: Please do NOT register services here. Use `registerSingleton()`
        //       from `workbench.common.main.ts` if the service is shared between
        //       desktop and web or `workbench.desktop.main.ts` if the service
        //       is desktop only.
        //
        // !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!

        return { serviceCollection, logService, storageService, configurationService };
    }

    private resolveWorkspaceIdentifier(
        environmentService: INativeWorkbenchEnvironmentService
    ): IAnyWorkspaceIdentifier {
        // Return early for when a folder or multi-root is opened
        if (this.configuration.workspace) {
            return this.configuration.workspace;
        }

        // Otherwise, workspace is empty, so we derive an identifier
        return toWorkspaceIdentifier(this.configuration.backupPath, environmentService.isExtensionDevelopment);
    }

    /**
     * The alternate location a local single-folder window has been persisted at. It is applied
     * without granting any trust. The main process has validated that it exists before loading the
     * window, so only its URI is checked here. `FolderLocationPersistenceContribution` has it
     * confirmed by a provider after startup.
     */
    private resolveFolderLocation(
        workspace: IAnyWorkspaceIdentifier,
        environmentService: INativeWorkbenchEnvironmentService
    ): URI | undefined {
        const persisted = environmentService.folderLocation;
        if (!persisted || !isSingleFolderWorkspaceIdentifier(workspace) || workspace.uri.scheme !== Schemas.file) {
            return undefined;
        }

        const location = URI.parse(persisted.uri);
        return location.scheme === Schemas.file ? location : undefined;
    }

    private async createWorkspaceService(
        workspace: IAnyWorkspaceIdentifier,
        environmentService: INativeWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        userDataProfilesService: IUserDataProfilesService,
        fileService: FileService,
        remoteAgentService: IRemoteAgentService,
        uriIdentityService: IUriIdentityService,
        logService: ILogService,
        policyService: IPolicyService
    ): Promise<WorkspaceService> {
        const configurationCache = new ConfigurationCache(
            [Schemas.file, Schemas.vscodeUserData] /* Cache all non native resources */,
            environmentService,
            fileService
        );
        const workspaceService = new WorkspaceService(
            { remoteAuthority: environmentService.remoteAuthority, configurationCache },
            environmentService,
            userDataProfileService,
            userDataProfilesService,
            fileService,
            remoteAgentService,
            uriIdentityService,
            logService,
            policyService
        );

        try {
            await workspaceService.initialize(workspace, this.resolveFolderLocation(workspace, environmentService));
        } catch (error) {
            onUnexpectedError(error);
        }

        return workspaceService;
    }

    private async createStorageService(
        workspace: IAnyWorkspaceIdentifier,
        environmentService: INativeWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        userDataProfilesService: IUserDataProfilesService,
        mainProcessService: IMainProcessService
    ): Promise<NativeWorkbenchStorageService> {
        const storageService = new NativeWorkbenchStorageService(
            workspace,
            userDataProfileService,
            userDataProfilesService,
            mainProcessService,
            environmentService
        );

        try {
            await storageService.initialize();

            return storageService;
        } catch (error) {
            onUnexpectedError(error);

            return storageService;
        }
    }

    private async createKeyboardLayoutService(
        mainProcessService: IMainProcessService
    ): Promise<NativeKeyboardLayoutService> {
        const keyboardLayoutService = new NativeKeyboardLayoutService(mainProcessService);

        try {
            await keyboardLayoutService.initialize();

            return keyboardLayoutService;
        } catch (error) {
            onUnexpectedError(error);

            return keyboardLayoutService;
        }
    }
}

export function main(configuration: INativeWindowConfiguration): Promise<void> {
    const workbench = new DesktopMain(configuration);

    return workbench.open();
}
