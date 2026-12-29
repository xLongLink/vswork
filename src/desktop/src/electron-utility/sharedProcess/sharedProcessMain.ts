/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { hostname, release } from 'os';

import { getDesktopEnvironment } from '@vswork/core/common/desktopEnvironmentInfo.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { handleAsync, onUnexpectedError, setUnexpectedErrorHandler } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { combinedDisposable, Disposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isLinux } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { markNodeCompileCacheReady } from '@vswork/core/node/nodeCompileCache.js';
import { getCodeDisplayProtocol, getDisplayProtocol } from '@vswork/core/node/osDisplayProtocolInfo.js';
import { getOSReleaseInfo } from '@vswork/core/node/osReleaseInfo.js';
import { ProxyChannel, StaticRouter } from '@vswork/core/parts/ipc/common/ipc.js';
import {
    IClientConnectionFilter,
    once,
    Server as UtilityProcessMessagePortServer
} from '@vswork/core/parts/ipc/node/ipc.mp.js';
import { MessageEvent, MessagePortMain } from '@vswork/core/parts/sandbox/node/electronTypes.js';
import { PlaywrightChannel } from '@vswork/platform/browserView/node/playwrightChannel.js';
import { IChecksumService } from '@vswork/platform/checksum/common/checksumService.js';
import { ChecksumService } from '@vswork/platform/checksum/node/checksumService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ConfigurationService } from '@vswork/platform/configuration/common/configurationService.js';
import { IDiagnosticsService } from '@vswork/platform/diagnostics/common/diagnostics.js';
import { DiagnosticsService } from '@vswork/platform/diagnostics/node/diagnosticsService.js';
import { IDownloadService } from '@vswork/platform/download/common/download.js';
import { DownloadService } from '@vswork/platform/download/common/downloadService.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { NativeEnvironmentService } from '@vswork/platform/environment/node/environmentService.js';
import { AllowedExtensionsService } from '@vswork/platform/extensionManagement/common/allowedExtensionsService.js';
import { GlobalExtensionEnablementService } from '@vswork/platform/extensionManagement/common/extensionEnablementService.js';
import { IExtensionGalleryManifestService } from '@vswork/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionGalleryManifestIPCService } from '@vswork/platform/extensionManagement/common/extensionGalleryManifestServiceIpc.js';
import { ExtensionGalleryService } from '@vswork/platform/extensionManagement/common/extensionGalleryService.js';
import {
    IAllowedExtensionsService,
    IExtensionGalleryService,
    IExtensionManagementService,
    IExtensionTipsService,
    IGlobalExtensionEnablementService
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import {
    ExtensionManagementChannel,
    ExtensionTipsChannel
} from '@vswork/platform/extensionManagement/common/extensionManagementIpc.js';
import { IExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/common/extensionsProfileScannerService.js';
import { IExtensionsScannerService } from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
import {
    ExtensionStorageService,
    IExtensionStorageService
} from '@vswork/platform/extensionManagement/common/extensionStorage.js';
import {
    ExtensionManagementService,
    INativeServerExtensionManagementService
} from '@vswork/platform/extensionManagement/node/extensionManagementService.js';
import {
    ExtensionSignatureVerificationService,
    IExtensionSignatureVerificationService
} from '@vswork/platform/extensionManagement/node/extensionSignatureVerificationService.js';
import { ExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/node/extensionsProfileScannerService.js';
import { ExtensionsScannerService } from '@vswork/platform/extensionManagement/node/extensionsScannerService.js';
import { ExtensionTipsService } from '@vswork/platform/extensionManagement/node/extensionTipsService.js';
import { IExtensionRecommendationNotificationService } from '@vswork/platform/extensionRecommendations/common/extensionRecommendations.js';
import { ExtensionRecommendationNotificationServiceChannelClient } from '@vswork/platform/extensionRecommendations/common/extensionRecommendationsIpc.js';
import {
    DiskFileSystemProviderClient,
    LOCAL_FILE_SYSTEM_CHANNEL_NAME
} from '@vswork/platform/files/common/diskFileSystemProviderClient.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '@vswork/platform/files/node/diskFileSystemProvider.js';
import { ILocalGitService } from '@vswork/platform/git/common/localGitService.js';
import { LocalGitService } from '@vswork/platform/git/node/localGitService.js';
import { IGitHubService } from '@vswork/platform/github/common/githubService.js';
import { registerGitHubChannel } from '@vswork/platform/github/common/remote/ipcServer.js';
import { SharedProcessGitHubService } from '@vswork/platform/github/electron-utility/githubService.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { IMainProcessService, MainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { NativeLanguagePackService } from '@vswork/platform/languagePacks/node/languagePacks.js';
import {
    ISharedProcessLifecycleService,
    SharedProcessLifecycleService
} from '@vswork/platform/lifecycle/node/sharedProcessLifecycleService.js';
import {
    ConsoleLogger,
    ILoggerService,
    ILogService,
    isDevConsoleLogForwardingEnabled,
    LoggerGroup,
    registerDevConsoleLogForwarder
} from '@vswork/platform/log/common/log.js';
import { LoggerChannelClient } from '@vswork/platform/log/common/logIpc.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import { AllowedMcpServersService } from '@vswork/platform/mcp/common/allowedMcpServersService.js';
import { IMcpGalleryManifestService } from '@vswork/platform/mcp/common/mcpGalleryManifest.js';
import { McpGalleryManifestIPCService } from '@vswork/platform/mcp/common/mcpGalleryManifestServiceIpc.js';
import { McpGalleryService } from '@vswork/platform/mcp/common/mcpGalleryService.js';
import {
    IAllowedMcpServersService,
    IMcpGalleryService,
    IMcpManagementService
} from '@vswork/platform/mcp/common/mcpManagement.js';
import { McpManagementChannel } from '@vswork/platform/mcp/common/mcpManagementIpc.js';
import {
    IMcpResourceScannerService,
    McpResourceScannerService
} from '@vswork/platform/mcp/common/mcpResourceScannerService.js';
import { McpManagementService } from '@vswork/platform/mcp/node/mcpManagementService.js';
import { IMeteredConnectionService } from '@vswork/platform/meteredConnection/common/meteredConnection.js';
import {
    METERED_CONNECTION_CHANNEL,
    MeteredConnectionChannelClient
} from '@vswork/platform/meteredConnection/common/meteredConnectionIpc.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { NativeHostService } from '@vswork/platform/native/common/nativeHostService.js';
import { AgentNetworkFilterService } from '@vswork/platform/networkFilter/common/networkFilterService.js';
import { IPolicyService, NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import { PolicyChannelClient } from '@vswork/platform/policy/common/policyIpc.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IV8InspectProfilingService } from '@vswork/platform/profiling/common/profiling.js';
import { InspectProfilingService as V8InspectProfilingService } from '@vswork/platform/profiling/node/profilingService.js';
import { RemoteConnectionType } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import {
    IRemoteSocketFactoryService,
    RemoteSocketFactoryService
} from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import {
    ipcSharedProcessTunnelChannelName,
    ISharedProcessTunnelService
} from '@vswork/platform/remote/common/sharedProcessTunnelService.js';
import { nodeSocketFactory } from '@vswork/platform/remote/node/nodeSocketFactory.js';
import { IRemoteTunnelService } from '@vswork/platform/remoteTunnel/common/remoteTunnel.js';
import { RemoteTunnelService } from '@vswork/platform/remoteTunnel/node/remoteTunnelService.js';
import {
    ITunnelProcessCoordinator,
    TunnelProcessCoordinator
} from '@vswork/platform/remoteTunnel/node/tunnelProcessCoordinator.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { RequestService } from '@vswork/platform/request/electron-utility/requestService.js';
import {
    SharedProcessLifecycle,
    SharedProcessRawConnection
} from '@vswork/platform/sharedProcess/common/sharedProcess.js';
import { ISharedProcessConfiguration } from '@vswork/platform/sharedProcess/node/sharedProcess.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';
import { SignService } from '@vswork/platform/sign/node/signService.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { RemoteStorageService } from '@vswork/platform/storage/common/storageService.js';
import { resolveCommonProperties } from '@vswork/platform/telemetry/common/commonProperties.js';
import { ICustomEndpointTelemetryService, ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TelemetryAppenderChannel } from '@vswork/platform/telemetry/common/telemetryIpc.js';
import { TelemetryLogAppender } from '@vswork/platform/telemetry/common/telemetryLogAppender.js';
import { TelemetryService } from '@vswork/platform/telemetry/common/telemetryService.js';
import {
    getPiiPathsFromEnvironment,
    getUserContentPathsFromEnvironment,
    isInternalTelemetry,
    isLoggingOnly,
    ITelemetryAppender,
    NullAppender,
    NullTelemetryService,
    supportsTelemetry
} from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { OneDataSystemAppender } from '@vswork/platform/telemetry/node/1dsAppender.js';
import { CustomEndpointTelemetryService } from '@vswork/platform/telemetry/node/customEndpointTelemetryService.js';
import { ISharedTunnelsService } from '@vswork/platform/tunnel/common/tunnel.js';
import { SharedProcessTunnelService } from '@vswork/platform/tunnel/node/sharedProcessTunnelService.js';
import { SharedTunnelsService } from '@vswork/platform/tunnel/node/tunnelService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { UserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfileIpc.js';
import { IUserDataProfileStorageService } from '@vswork/platform/userDataProfile/common/userDataProfileStorageService.js';
import { SharedProcessUserDataProfileStorageService } from '@vswork/platform/userDataProfile/node/userDataProfileStorageService.js';
import {
    IgnoredExtensionsManagementService,
    IIgnoredExtensionsManagementService
} from '@vswork/platform/userDataSync/common/ignoredExtensions.js';
import {
    IUserDataSyncEnablementService,
    IUserDataSyncLocalStoreService,
    IUserDataSyncLogService,
    IUserDataSyncResourceProviderService,
    IUserDataSyncService,
    IUserDataSyncStoreManagementService,
    IUserDataSyncStoreService,
    IUserDataSyncUtilService,
    registerConfiguration as registerUserDataSyncConfiguration
} from '@vswork/platform/userDataSync/common/userDataSync.js';
import {
    IUserDataSyncAccountService,
    UserDataSyncAccountService
} from '@vswork/platform/userDataSync/common/userDataSyncAccount.js';
import { UserDataSyncEnablementService } from '@vswork/platform/userDataSync/common/userDataSyncEnablementService.js';
import {
    UserDataSyncAccountServiceChannel,
    UserDataSyncStoreManagementServiceChannel
} from '@vswork/platform/userDataSync/common/userDataSyncIpc.js';
import { UserDataSyncLocalStoreService } from '@vswork/platform/userDataSync/common/userDataSyncLocalStoreService.js';
import { UserDataSyncLogService } from '@vswork/platform/userDataSync/common/userDataSyncLog.js';
import {
    IUserDataSyncMachinesService,
    UserDataSyncMachinesService
} from '@vswork/platform/userDataSync/common/userDataSyncMachines.js';
import { UserDataSyncResourceProviderService } from '@vswork/platform/userDataSync/common/userDataSyncResourceProvider.js';
import { UserDataSyncService } from '@vswork/platform/userDataSync/common/userDataSyncService.js';
import { UserDataSyncServiceChannel } from '@vswork/platform/userDataSync/common/userDataSyncServiceIpc.js';
import {
    UserDataSyncStoreManagementService,
    UserDataSyncStoreService
} from '@vswork/platform/userDataSync/common/userDataSyncStoreService.js';
import { UserDataAutoSyncService } from '@vswork/platform/userDataSync/node/userDataAutoSyncService.js';
import { ISharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';
import { SharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/node/sharedWebContentExtractorService.js';
import { ActiveWindowManager } from '@vswork/platform/windows/node/windowTracker.js';

import { CodeCacheCleaner } from './contrib/codeCacheCleaner.js';
import { DefaultExtensionsInitializer } from './contrib/defaultExtensionsInitializer.js';
import { ExtensionsContributions } from './contrib/extensions.js';
import { LanguagePackCachedDataCleaner } from './contrib/languagePackCachedDataCleaner.js';
import { LocalizationsUpdater } from './contrib/localizationsUpdater.js';
import { LogsDataCleaner } from './contrib/logsDataCleaner.js';
import { UnusedWorkspaceStorageDataCleaner } from './contrib/storageDataCleaner.js';
import { UserDataProfilesCleaner } from './contrib/userDataProfilesCleaner.js';

class SharedProcessMain extends Disposable implements IClientConnectionFilter {
    private readonly server = this._register(new UtilityProcessMessagePortServer(this));

    private lifecycleService: SharedProcessLifecycleService | undefined = undefined;

    private readonly onDidWindowConnectRaw = this._register(new Emitter<MessagePortMain>());

    constructor(private configuration: ISharedProcessConfiguration) {
        super();

        this.registerListeners();
    }

    private registerListeners(): void {
        // Shared process lifecycle
        let didExit = false;
        const onExit = () => {
            if (!didExit) {
                didExit = true;

                this.lifecycleService?.fireOnWillShutdown();
                this.dispose();
            }
        };
        process.once('exit', onExit);
        once(process.parentPort, SharedProcessLifecycle.exit, onExit);
    }

    async init(): Promise<void> {
        // Services
        const instantiationService = await this.initServices();

        // Config
        registerUserDataSyncConfiguration();

        instantiationService.invokeFunction((accessor) => {
            const logService = accessor.get(ILogService);
            const telemetryService = accessor.get(ITelemetryService);

            // Log info
            logService.trace('sharedProcess configuration', JSON.stringify(this.configuration));

            // Channels
            this.initChannels(accessor);

            // Error handler
            this.registerErrorHandler(logService);

            // Report Client OS/DE Info
            this.reportClientOSInfo(telemetryService, logService)?.catch(onUnexpectedError);
        });

        // Instantiate Contributions
        this._register(
            combinedDisposable(
                instantiationService.createInstance(CodeCacheCleaner, this.configuration.codeCachePath),
                instantiationService.createInstance(LanguagePackCachedDataCleaner),
                instantiationService.createInstance(UnusedWorkspaceStorageDataCleaner),
                instantiationService.createInstance(LogsDataCleaner),
                instantiationService.createInstance(LocalizationsUpdater),
                instantiationService.createInstance(ExtensionsContributions),
                instantiationService.createInstance(UserDataProfilesCleaner),
                instantiationService.createInstance(DefaultExtensionsInitializer)
            )
        );
    }

    private async initServices(): Promise<IInstantiationService> {
        const services = new ServiceCollection();

        // Product
        const productService = { _serviceBrand: undefined, ...product };
        services.set(IProductService, productService);

        // Main Process
        const mainRouter = new StaticRouter((ctx) => ctx === 'main');
        const mainProcessService = new MainProcessService(this.server, mainRouter);
        services.set(IMainProcessService, mainProcessService);

        // Policies
        const policyService = this.configuration.policiesData
            ? new PolicyChannelClient(this.configuration.policiesData, mainProcessService.getChannel('policy'))
            : new NullPolicyService();
        services.set(IPolicyService, policyService);

        // Environment
        const environmentService = new NativeEnvironmentService(this.configuration.args, productService);
        services.set(INativeEnvironmentService, environmentService);

        // Logger
        const loggerService = new LoggerChannelClient(
            undefined,
            this.configuration.logLevel,
            environmentService.logsHome,
            this.configuration.loggers.map((loggerResource) => ({
                ...loggerResource,
                resource: URI.revive(loggerResource.resource)
            })),
            mainProcessService.getChannel('logger')
        );
        services.set(ILoggerService, loggerService);

        // Log
        const sharedLogGroup: LoggerGroup = { id: 'shared', name: localize('sharedLog', 'Shared') };
        const logger = this._register(
            loggerService.createLogger('sharedprocess', {
                name: localize('sharedLog', 'Shared'),
                group: sharedLogGroup
            })
        );
        const consoleLogger = this._register(new ConsoleLogger(logger.getLevel()));
        const logService = this._register(new LogService(logger, [consoleLogger]));
        if (!environmentService.isBuilt && isDevConsoleLogForwardingEnabled) {
            this._register(registerDevConsoleLogForwarder(logService));
        }
        services.set(ILogService, logService);

        // Lifecycle
        this.lifecycleService = this._register(new SharedProcessLifecycleService(logService));
        services.set(ISharedProcessLifecycleService, this.lifecycleService);

        // Files
        const fileService = this._register(new FileService(logService));
        services.set(IFileService, fileService);

        const diskFileSystemProvider = this._register(new DiskFileSystemProvider(logService));
        fileService.registerProvider(Schemas.file, diskFileSystemProvider);

        // URI Identity
        const uriIdentityService = new UriIdentityService(fileService);
        services.set(IUriIdentityService, uriIdentityService);

        // User Data Profiles
        const userDataProfilesService = this._register(
            new UserDataProfilesService(
                this.configuration.profiles.all,
                URI.revive(this.configuration.profiles.home).with({
                    scheme: environmentService.userRoamingDataHome.scheme
                }),
                mainProcessService.getChannel('userDataProfiles')
            )
        );
        services.set(IUserDataProfilesService, userDataProfilesService);

        const userDataFileSystemProvider = this._register(
            new FileUserDataProvider(
                Schemas.file,
                // Specifically for user data, use the disk file system provider
                // from the main process to enable atomic read/write operations.
                // Since user data can change very frequently across multiple
                // processes, we want a single process handling these operations.
                this._register(
                    new DiskFileSystemProviderClient(mainProcessService.getChannel(LOCAL_FILE_SYSTEM_CHANNEL_NAME), {
                        pathCaseSensitive: isLinux
                    })
                ),
                Schemas.vscodeUserData,
                userDataProfilesService,
                uriIdentityService,
                logService
            )
        );
        fileService.registerProvider(Schemas.vscodeUserData, userDataFileSystemProvider);

        // Configuration
        const configurationService = this._register(
            new ConfigurationService(
                userDataProfilesService.defaultProfile.settingsResource,
                fileService,
                policyService,
                logService
            )
        );
        services.set(IConfigurationService, configurationService);

        // Storage (global access only)
        const storageService = new RemoteStorageService(
            undefined,
            {
                defaultProfile: userDataProfilesService.defaultProfile,
                currentProfile: userDataProfilesService.defaultProfile
            },
            mainProcessService,
            environmentService
        );
        services.set(IStorageService, storageService);
        this._register(toDisposable(handleAsync(() => storageService.flush())));

        // Initialize config & storage in parallel
        await Promise.all([configurationService.initialize(), storageService.initialize()]);

        // Request
        const networkLogger = this._register(
            loggerService.createLogger(`network-shared`, {
                name: localize('networkk', 'Network'),
                group: sharedLogGroup
            })
        );
        const requestService = new RequestService(
            configurationService,
            environmentService,
            this._register(new LogService(networkLogger))
        );
        services.set(IRequestService, requestService);

        // Checksum
        services.set(
            IChecksumService,
            new SyncDescriptor(ChecksumService, undefined, false /* proxied to other processes */)
        );

        // V8 Inspect profiler
        services.set(
            IV8InspectProfilingService,
            new SyncDescriptor(V8InspectProfilingService, undefined, false /* proxied to other processes */)
        );

        // Native Host
        const nativeHostService = new NativeHostService(
            -1 /* we are not running in a browser window context */,
            mainProcessService
        ) as INativeHostService;
        services.set(INativeHostService, nativeHostService);

        // Metered Connection
        const meteredConnectionService = this._register(
            new MeteredConnectionChannelClient(mainProcessService.getChannel(METERED_CONNECTION_CHANNEL))
        );
        services.set(IMeteredConnectionService, meteredConnectionService);

        // Download
        services.set(IDownloadService, new SyncDescriptor(DownloadService, undefined, true));

        // Extension recommendations
        const activeWindowManager = this._register(new ActiveWindowManager(nativeHostService));
        const activeWindowRouter = new StaticRouter((ctx) =>
            activeWindowManager.getActiveClientId().then((id) => ctx === id)
        );
        services.set(
            IExtensionRecommendationNotificationService,
            new ExtensionRecommendationNotificationServiceChannelClient(
                this.server.getChannel('extensionRecommendationNotification', activeWindowRouter)
            )
        );

        // Telemetry
        let telemetryService: ITelemetryService;
        const appenders: ITelemetryAppender[] = [];
        const internalTelemetry = isInternalTelemetry(productService, configurationService);
        if (supportsTelemetry(productService, environmentService)) {
            const logAppender = new TelemetryLogAppender('', false, loggerService, environmentService, productService);
            appenders.push(logAppender);
            if (!isLoggingOnly(productService, environmentService) && productService.aiConfig?.ariaKey) {
                const collectorAppender = new OneDataSystemAppender(
                    requestService,
                    internalTelemetry,
                    'monacoworkbench',
                    null,
                    productService.aiConfig.ariaKey
                );
                this._register(toDisposable(handleAsync(() => collectorAppender.flush()))); // Ensure the 1DS appender is disposed so that it flushes remaining data
                appenders.push(collectorAppender);
            }

            telemetryService = new TelemetryService(
                {
                    appenders,
                    commonProperties: resolveCommonProperties(
                        release(),
                        hostname(),
                        process.arch,
                        productService.commit,
                        productService.version,
                        this.configuration.machineId,
                        this.configuration.sqmId,
                        this.configuration.devDeviceId,
                        internalTelemetry,
                        productService.date
                    ),
                    sendErrorTelemetry: true,
                    piiPaths: getPiiPathsFromEnvironment(environmentService),
                    userContentPaths: getUserContentPathsFromEnvironment(environmentService),
                    meteredConnectionService
                },
                configurationService,
                productService
            );
        } else {
            telemetryService = NullTelemetryService;
            const nullAppender = NullAppender;
            appenders.push(nullAppender);
        }

        this.server.registerChannel('telemetryAppender', new TelemetryAppenderChannel(appenders));
        services.set(ITelemetryService, telemetryService);
        services.set(
            IGitHubService,
            this._register(
                new SharedProcessGitHubService(
                    nativeHostService,
                    configurationService,
                    environmentService,
                    productService,
                    logService,
                    telemetryService
                )
            )
        );

        // Custom Endpoint Telemetry
        const customEndpointTelemetryService = new CustomEndpointTelemetryService(
            configurationService,
            telemetryService,
            loggerService,
            environmentService,
            productService
        );
        services.set(ICustomEndpointTelemetryService, customEndpointTelemetryService);

        // Extension Management
        services.set(
            IExtensionsProfileScannerService,
            new SyncDescriptor(ExtensionsProfileScannerService, undefined, true)
        );
        services.set(IExtensionsScannerService, new SyncDescriptor(ExtensionsScannerService, undefined, true));
        services.set(
            IExtensionSignatureVerificationService,
            new SyncDescriptor(ExtensionSignatureVerificationService, undefined, true)
        );
        services.set(IAllowedExtensionsService, new SyncDescriptor(AllowedExtensionsService, undefined, true));
        services.set(
            INativeServerExtensionManagementService,
            new SyncDescriptor(ExtensionManagementService, undefined, true)
        );

        // MCP Management
        services.set(IAllowedMcpServersService, new SyncDescriptor(AllowedMcpServersService, undefined, true));
        services.set(IMcpGalleryManifestService, new McpGalleryManifestIPCService(this.server));
        services.set(IMcpGalleryService, new SyncDescriptor(McpGalleryService, undefined, true));
        services.set(IMcpResourceScannerService, new SyncDescriptor(McpResourceScannerService, undefined, true));
        services.set(IMcpManagementService, new SyncDescriptor(McpManagementService, undefined, true));

        // Extension Gallery
        services.set(
            IExtensionGalleryManifestService,
            new ExtensionGalleryManifestIPCService(this.server, logService, productService)
        );
        services.set(IExtensionGalleryService, new SyncDescriptor(ExtensionGalleryService, undefined, true));

        // Extension Tips
        services.set(
            IExtensionTipsService,
            new SyncDescriptor(
                ExtensionTipsService,
                undefined,
                false /* Eagerly scans and computes exe based recommendations */
            )
        );

        // Localizations
        services.set(
            ILanguagePackService,
            new SyncDescriptor(NativeLanguagePackService, undefined, false /* proxied to other processes */)
        );

        // Diagnostics
        services.set(
            IDiagnosticsService,
            new SyncDescriptor(DiagnosticsService, undefined, false /* proxied to other processes */)
        );

        // Settings Sync
        services.set(IUserDataSyncAccountService, new SyncDescriptor(UserDataSyncAccountService, undefined, true));
        services.set(IUserDataSyncLogService, new SyncDescriptor(UserDataSyncLogService, undefined, true));
        services.set(
            IUserDataSyncUtilService,
            ProxyChannel.toService(this.server.getChannel('userDataSyncUtil', (client) => client.ctx !== 'main'))
        );
        services.set(
            IGlobalExtensionEnablementService,
            new SyncDescriptor(
                GlobalExtensionEnablementService,
                undefined,
                false /* Eagerly resets installed extensions */
            )
        );
        services.set(
            IIgnoredExtensionsManagementService,
            new SyncDescriptor(IgnoredExtensionsManagementService, undefined, true)
        );
        services.set(IExtensionStorageService, new SyncDescriptor(ExtensionStorageService));
        services.set(
            IUserDataSyncStoreManagementService,
            new SyncDescriptor(UserDataSyncStoreManagementService, undefined, true)
        );
        services.set(IUserDataSyncStoreService, new SyncDescriptor(UserDataSyncStoreService, undefined, true));
        services.set(IUserDataSyncMachinesService, new SyncDescriptor(UserDataSyncMachinesService, undefined, true));
        services.set(
            IUserDataSyncLocalStoreService,
            new SyncDescriptor(UserDataSyncLocalStoreService, undefined, false /* Eagerly cleans up old backups */)
        );
        services.set(
            IUserDataSyncEnablementService,
            new SyncDescriptor(UserDataSyncEnablementService, undefined, true)
        );
        services.set(
            IUserDataSyncService,
            new SyncDescriptor(UserDataSyncService, undefined, false /* Initializes the Sync State */)
        );
        services.set(
            IUserDataProfileStorageService,
            new SyncDescriptor(SharedProcessUserDataProfileStorageService, undefined, true)
        );
        services.set(
            IUserDataSyncResourceProviderService,
            new SyncDescriptor(UserDataSyncResourceProviderService, undefined, true)
        );

        // Signing
        services.set(ISignService, new SyncDescriptor(SignService, undefined, false /* proxied to other processes */));

        // Tunnel
        const remoteSocketFactoryService = new RemoteSocketFactoryService();
        services.set(IRemoteSocketFactoryService, remoteSocketFactoryService);
        remoteSocketFactoryService.register(RemoteConnectionType.WebSocket, nodeSocketFactory);
        services.set(ISharedTunnelsService, new SyncDescriptor(SharedTunnelsService));
        services.set(ISharedProcessTunnelService, new SyncDescriptor(SharedProcessTunnelService));

        // Remote Tunnel
        services.set(ITunnelProcessCoordinator, new SyncDescriptor(TunnelProcessCoordinator, [undefined], true));
        services.set(IRemoteTunnelService, new SyncDescriptor(RemoteTunnelService));

        // Web Content Extractor
        services.set(ISharedWebContentExtractorService, new SyncDescriptor(SharedWebContentExtractorService));

        // Local Git
        services.set(
            ILocalGitService,
            new SyncDescriptor(LocalGitService, undefined, false /* proxied to other processes */)
        );

        return new InstantiationService(services);
    }

    private initChannels(accessor: ServicesAccessor): void {
        this._register(registerGitHubChannel(this.server, accessor.get(IGitHubService)));

        // Extensions Management
        const channel = new ExtensionManagementChannel(accessor.get(IExtensionManagementService), () => null);
        this.server.registerChannel('extensions', channel);

        // Mcp Management
        const mcpManagementChannel = new McpManagementChannel(accessor.get(IMcpManagementService), () => null);
        this.server.registerChannel('mcpManagement', mcpManagementChannel);

        // Language Packs
        const languagePacksChannel = ProxyChannel.fromService(accessor.get(ILanguagePackService), this._store);
        this.server.registerChannel('languagePacks', languagePacksChannel);

        // Diagnostics
        const diagnosticsChannel = ProxyChannel.fromService(accessor.get(IDiagnosticsService), this._store);
        this.server.registerChannel('diagnostics', diagnosticsChannel);

        // Extension Tips
        const extensionTipsChannel = new ExtensionTipsChannel(accessor.get(IExtensionTipsService));
        this.server.registerChannel('extensionTipsService', extensionTipsChannel);

        // Checksum
        const checksumChannel = ProxyChannel.fromService(accessor.get(IChecksumService), this._store);
        this.server.registerChannel('checksum', checksumChannel);

        // Profiling
        const profilingChannel = ProxyChannel.fromService(accessor.get(IV8InspectProfilingService), this._store);
        this.server.registerChannel('v8InspectProfiling', profilingChannel);

        // Settings Sync
        const userDataSyncMachineChannel = ProxyChannel.fromService(
            accessor.get(IUserDataSyncMachinesService),
            this._store
        );
        this.server.registerChannel('userDataSyncMachines', userDataSyncMachineChannel);

        // Custom Endpoint Telemetry
        const customEndpointTelemetryChannel = ProxyChannel.fromService(
            accessor.get(ICustomEndpointTelemetryService),
            this._store
        );
        this.server.registerChannel('customEndpointTelemetry', customEndpointTelemetryChannel);

        const userDataSyncAccountChannel = new UserDataSyncAccountServiceChannel(
            accessor.get(IUserDataSyncAccountService)
        );
        this.server.registerChannel('userDataSyncAccount', userDataSyncAccountChannel);

        const userDataSyncStoreManagementChannel = new UserDataSyncStoreManagementServiceChannel(
            accessor.get(IUserDataSyncStoreManagementService)
        );
        this.server.registerChannel('userDataSyncStoreManagement', userDataSyncStoreManagementChannel);

        const userDataSyncChannel = new UserDataSyncServiceChannel(
            accessor.get(IUserDataSyncService),
            accessor.get(IUserDataProfilesService),
            accessor.get(ILogService)
        );
        this.server.registerChannel('userDataSync', userDataSyncChannel);

        const userDataAutoSync = this._register(
            accessor.get(IInstantiationService).createInstance(UserDataAutoSyncService)
        );
        this.server.registerChannel('userDataAutoSync', ProxyChannel.fromService(userDataAutoSync, this._store));

        this.server.registerChannel(
            'IUserDataSyncResourceProviderService',
            ProxyChannel.fromService(accessor.get(IUserDataSyncResourceProviderService), this._store)
        );

        // Tunnel
        const sharedProcessTunnelChannel = ProxyChannel.fromService(
            accessor.get(ISharedProcessTunnelService),
            this._store
        );
        this.server.registerChannel(ipcSharedProcessTunnelChannelName, sharedProcessTunnelChannel);

        // Remote Tunnel
        const remoteTunnelChannel = ProxyChannel.fromService(accessor.get(IRemoteTunnelService), this._store);
        this.server.registerChannel('remoteTunnel', remoteTunnelChannel);

        // Web Content Extractor
        const webContentExtractorChannel = ProxyChannel.fromService(
            accessor.get(ISharedWebContentExtractorService),
            this._store
        );
        this.server.registerChannel('sharedWebContentExtractor', webContentExtractorChannel);

        // Playwright
        const agentNetworkFilterService = this._register(
            new AgentNetworkFilterService(accessor.get(IConfigurationService))
        );
        const playwrightChannel = this._register(
            new PlaywrightChannel(
                this.server,
                accessor.get(IMainProcessService),
                accessor.get(ILogService),
                agentNetworkFilterService,
                accessor.get(ITelemetryService)
            )
        );
        this.server.registerChannel('playwright', playwrightChannel);

        // Local Git
        const localGitChannel = ProxyChannel.fromService(accessor.get(ILocalGitService), this._store);
        this.server.registerChannel('localGit', localGitChannel);
    }

    private registerErrorHandler(logService: ILogService): void {
        // Listen on global error events
        process.on('uncaughtException', (error) => onUnexpectedError(error));
        process.on('unhandledRejection', (reason: unknown) => onUnexpectedError(reason));

        // Install handler for unexpected errors
        setUnexpectedErrorHandler((error) => {
            const message = toErrorMessage(error, true);
            if (!message) {
                return;
            }

            logService.error(`[uncaught exception in sharedProcess]: ${message}`);
        });
    }

    private async reportClientOSInfo(telemetryService: ITelemetryService, logService: ILogService): Promise<void> {
        if (isLinux) {
            const [releaseInfo, displayProtocol] = await Promise.all([
                getOSReleaseInfo(logService.error.bind(logService)),
                getDisplayProtocol(logService.error.bind(logService))
            ]);
            const desktopEnvironment = getDesktopEnvironment();
            const codeSessionType = getCodeDisplayProtocol(displayProtocol, this.configuration.args['ozone-platform']);
            if (releaseInfo) {
                type ClientPlatformInfoClassification = {
                    platformId: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the operating system without any version information.';
                    };
                    platformVersionId: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the operating system version excluding any name information or release code.';
                    };
                    platformIdLike: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the operating system the current OS derivate is closely related to.';
                    };
                    desktopEnvironment: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the desktop environment the user is using.';
                    };
                    displayProtocol: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the users display protocol type.';
                    };
                    codeDisplayProtocol: {
                        classification: 'SystemMetaData';
                        purpose: 'FeatureInsight';
                        comment: 'A string identifying the vscode display protocol type.';
                    };
                    owner: 'benibenj';
                    comment: 'Provides insight into the distro and desktop environment information on Linux.';
                };
                type ClientPlatformInfoEvent = {
                    platformId: string;
                    platformVersionId: string | undefined;
                    platformIdLike: string | undefined;
                    desktopEnvironment: string | undefined;
                    displayProtocol: string | undefined;
                    codeDisplayProtocol: string | undefined;
                };
                telemetryService.publicLog2<ClientPlatformInfoEvent, ClientPlatformInfoClassification>(
                    'clientPlatformInfo',
                    {
                        platformId: releaseInfo.id,
                        platformVersionId: releaseInfo.version_id,
                        platformIdLike: releaseInfo.id_like,
                        desktopEnvironment: desktopEnvironment,
                        displayProtocol: displayProtocol,
                        codeDisplayProtocol: codeSessionType
                    }
                );
            }
        }
    }

    handledClientConnection(e: MessageEvent): boolean {
        // This filter on message port messages will look for
        // attempts of a window to connect raw to the shared
        // process to handle these connections separate from
        // our IPC based protocol.

        if (e.data !== SharedProcessRawConnection.response) {
            return false;
        }

        const port = e.ports.at(0);
        if (port) {
            this.onDidWindowConnectRaw.fire(port);

            return true;
        }

        return false;
    }
}

export async function main(configuration: ISharedProcessConfiguration): Promise<void> {
    // create shared process and signal back to main that we are
    // ready to accept message ports as client connections

    try {
        const sharedProcess = new SharedProcessMain(configuration);
        process.parentPort.postMessage(SharedProcessLifecycle.ipcReady);

        // await initialization and signal this back to electron-main
        await sharedProcess.init();

        process.parentPort.postMessage(SharedProcessLifecycle.initDone);
        markNodeCompileCacheReady();
    } catch (error) {
        process.parentPort.postMessage({ error: String(error) });
    }
}

const handle = setTimeout(() => {
    process.parentPort.postMessage({ warning: '[SharedProcess] did not receive configuration within 30s...' });
}, 30000);

process.parentPort.once('message', (e: Electron.MessageEvent) => {
    clearTimeout(handle);
    main(e.data as ISharedProcessConfiguration)?.catch(onUnexpectedError);
});
