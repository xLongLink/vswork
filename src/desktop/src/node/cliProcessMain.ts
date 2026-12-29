/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { setDefaultResultOrder } from 'dns';
import * as fs from 'fs';
import { hostname, release } from 'os';

import { raceTimeout } from '@vswork/core/common/async.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import {
    getErrorCode,
    isSigPipeError,
    onUnexpectedError,
    setUnexpectedErrorHandler
} from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isAbsolute, join } from '@vswork/core/common/path.js';
import { isLinux, isMacintosh, isWindows } from '@vswork/core/common/platform.js';
import { LINUX_SYSTEM_POLICY_FILE_PATH } from '@vswork/core/common/policy.js';
import { cwd } from '@vswork/core/common/process.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { addUNCHostToAllowlist, getUNCHost } from '@vswork/core/node/unc.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ConfigurationService } from '@vswork/platform/configuration/common/configurationService.js';
import { IDownloadService } from '@vswork/platform/download/common/download.js';
import { DownloadService } from '@vswork/platform/download/common/downloadService.js';
import { NativeParsedArgs } from '@vswork/platform/environment/common/argv.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { NativeEnvironmentService } from '@vswork/platform/environment/node/environmentService.js';
import { AllowedExtensionsService } from '@vswork/platform/extensionManagement/common/allowedExtensionsService.js';
import { IExtensionGalleryManifestService } from '@vswork/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionGalleryManifestService } from '@vswork/platform/extensionManagement/common/extensionGalleryManifestService.js';
import { ExtensionGalleryServiceWithNoStorageService } from '@vswork/platform/extensionManagement/common/extensionGalleryService.js';
import {
    IAllowedExtensionsService,
    IExtensionGalleryService,
    InstallOptions
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionManagementCLI } from '@vswork/platform/extensionManagement/common/extensionManagementCLI.js';
import { IExtensionsProfileScannerService } from '@vswork/platform/extensionManagement/common/extensionsProfileScannerService.js';
import { IExtensionsScannerService } from '@vswork/platform/extensionManagement/common/extensionsScannerService.js';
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
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '@vswork/platform/files/node/diskFileSystemProvider.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { NativeLanguagePackService } from '@vswork/platform/languagePacks/node/languagePacks.js';
import {
    ConsoleLogger,
    getLogLevel,
    ILogger,
    ILoggerService,
    ILogService,
    LogLevel
} from '@vswork/platform/log/common/log.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import { LoggerService } from '@vswork/platform/log/node/loggerService.js';
import { AllowedMcpServersService } from '@vswork/platform/mcp/common/allowedMcpServersService.js';
import { IMcpGalleryManifestService } from '@vswork/platform/mcp/common/mcpGalleryManifest.js';
import { McpGalleryManifestService } from '@vswork/platform/mcp/common/mcpGalleryManifestService.js';
import { McpGalleryService } from '@vswork/platform/mcp/common/mcpGalleryService.js';
import {
    IAllowedMcpServersService,
    IMcpGalleryService,
    IMcpManagementService
} from '@vswork/platform/mcp/common/mcpManagement.js';
import { McpManagementCli } from '@vswork/platform/mcp/common/mcpManagementCli.js';
import {
    IMcpResourceScannerService,
    McpResourceScannerService
} from '@vswork/platform/mcp/common/mcpResourceScannerService.js';
import { McpManagementService } from '@vswork/platform/mcp/node/mcpManagementService.js';
import { FilePolicyService } from '@vswork/platform/policy/common/filePolicyService.js';
import { IPolicyService, NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import { NativePolicyService } from '@vswork/platform/policy/node/nativePolicyService.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { RequestService } from '@vswork/platform/request/node/requestService.js';
import { SaveStrategy, StateReadonlyService } from '@vswork/platform/state/node/stateService.js';
import { resolveCommonProperties } from '@vswork/platform/telemetry/common/commonProperties.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { ITelemetryServiceConfig, TelemetryService } from '@vswork/platform/telemetry/common/telemetryService.js';
import {
    getPiiPathsFromEnvironment,
    getUserContentPathsFromEnvironment,
    isInternalTelemetry,
    ITelemetryAppender,
    NullTelemetryService,
    supportsTelemetry
} from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { OneDataSystemAppender } from '@vswork/platform/telemetry/node/1dsAppender.js';
import { buildTelemetryMessage } from '@vswork/platform/telemetry/node/telemetry.js';
import { resolveDevDeviceId, resolveMachineId, resolveSqmId } from '@vswork/platform/telemetry/node/telemetryUtils.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import { IUserDataProfile, IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { UserDataProfilesReadonlyService } from '@vswork/platform/userDataProfile/node/userDataProfile.js';

class CliMain extends Disposable {
    constructor(private argv: NativeParsedArgs) {
        super();

        this.registerListeners();
    }

    private registerListeners(): void {
        // Dispose on exit
        process.once('exit', () => this.dispose());
    }

    async run(): Promise<void> {
        // Services
        const [instantiationService, appenders] = await this.initServices();

        return instantiationService.invokeFunction(async (accessor) => {
            const logService = accessor.get(ILogService);
            const fileService = accessor.get(IFileService);
            const environmentService = accessor.get(INativeEnvironmentService);
            const userDataProfilesService = accessor.get(IUserDataProfilesService);

            // Log info
            logService.info('CLI main', this.argv);

            // Error handler
            this.registerErrorHandler(logService);

            // DNS result order
            // Refs https://github.com/microsoft/vscode/issues/264136
            setDefaultResultOrder('ipv4first');

            // Run based on argv
            await this.doRun(environmentService, fileService, userDataProfilesService, instantiationService);

            // Flush the remaining data in AI adapter (with 1s timeout)
            await Promise.allSettled(appenders.map((a) => raceTimeout(a.flush(), 1000)));
        });
    }

    private async initServices(): Promise<[IInstantiationService, ITelemetryAppender[]]> {
        const services = new ServiceCollection();

        // Product
        const productService = { _serviceBrand: undefined, ...product };
        services.set(IProductService, productService);

        // Environment
        const environmentService = new NativeEnvironmentService(this.argv, productService);
        services.set(INativeEnvironmentService, environmentService);

        // Init folders
        await Promise.all(
            [
                this.allowWindowsUNCPath(environmentService.appSettingsHome.with({ scheme: Schemas.file }).fsPath),
                this.allowWindowsUNCPath(environmentService.extensionsPath)
            ].map(async (path) => (path ? fs.promises.mkdir(path, { recursive: true }) : undefined))
        );

        // Logger
        const loggerService = new LoggerService(getLogLevel(environmentService), environmentService.logsHome);
        services.set(ILoggerService, loggerService);

        // Log
        const logger = this._register(loggerService.createLogger('cli', { name: localize('cli', 'CLI') }));
        const otherLoggers: ILogger[] = [];
        if (loggerService.getLogLevel() === LogLevel.Trace) {
            otherLoggers.push(new ConsoleLogger(loggerService.getLogLevel()));
        }

        const logService = this._register(new LogService(logger, otherLoggers));
        services.set(ILogService, logService);

        // Files
        const fileService = this._register(new FileService(logService));
        services.set(IFileService, fileService);

        const diskFileSystemProvider = this._register(new DiskFileSystemProvider(logService));
        fileService.registerProvider(Schemas.file, diskFileSystemProvider);

        // Uri Identity
        const uriIdentityService = new UriIdentityService(fileService);
        services.set(IUriIdentityService, uriIdentityService);

        // User Data Profiles
        const stateService = new StateReadonlyService(
            SaveStrategy.DELAYED,
            environmentService,
            logService,
            fileService
        );
        const userDataProfilesService = new UserDataProfilesReadonlyService(
            stateService,
            uriIdentityService,
            environmentService,
            fileService,
            logService
        );
        services.set(IUserDataProfilesService, userDataProfilesService);

        // Use FileUserDataProvider for user data to
        // enable atomic read / write operations.
        fileService.registerProvider(
            Schemas.vscodeUserData,
            new FileUserDataProvider(
                Schemas.file,
                diskFileSystemProvider,
                Schemas.vscodeUserData,
                userDataProfilesService,
                uriIdentityService,
                logService
            )
        );

        // Policy
        let policyService: IPolicyService | undefined;
        if (isWindows && productService.win32RegValueName) {
            policyService = this._register(new NativePolicyService(logService, productService.win32RegValueName));
        } else if (isMacintosh && productService.darwinBundleIdentifier) {
            policyService = this._register(new NativePolicyService(logService, productService.darwinBundleIdentifier));
        } else if (isLinux) {
            policyService = this._register(
                new FilePolicyService(URI.file(LINUX_SYSTEM_POLICY_FILE_PATH), fileService, logService)
            );
        } else if (environmentService.policyFile) {
            policyService = this._register(
                new FilePolicyService(environmentService.policyFile, fileService, logService)
            );
        } else {
            policyService = new NullPolicyService();
        }
        services.set(IPolicyService, policyService);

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

        // Initialize
        await Promise.all([stateService.init(), configurationService.initialize()]);

        // Get machine ID
        let machineId: string | undefined = undefined;
        try {
            machineId = await resolveMachineId(stateService, logService);
        } catch (error) {
            if (getErrorCode(error) !== 'ENOENT') {
                logService.error(error instanceof Error ? error : String(error));
            }
        }
        const sqmId = await resolveSqmId(stateService, logService);
        const devDeviceId = await resolveDevDeviceId(stateService, logService);

        // Initialize user data profiles after initializing the state
        await userDataProfilesService.init();

        // URI Identity
        services.set(IUriIdentityService, new UriIdentityService(fileService));

        // Request
        const requestService = new RequestService('local', configurationService, environmentService, logService);
        services.set(IRequestService, requestService);

        // Download Service
        services.set(IDownloadService, new SyncDescriptor(DownloadService, undefined, true));

        // Extensions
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
        services.set(IExtensionGalleryManifestService, new SyncDescriptor(ExtensionGalleryManifestService));
        services.set(
            IExtensionGalleryService,
            new SyncDescriptor(ExtensionGalleryServiceWithNoStorageService, undefined, true)
        );

        // Localizations
        services.set(ILanguagePackService, new SyncDescriptor(NativeLanguagePackService, undefined, false));

        // MCP
        services.set(IAllowedMcpServersService, new SyncDescriptor(AllowedMcpServersService, undefined, true));
        services.set(IMcpResourceScannerService, new SyncDescriptor(McpResourceScannerService, undefined, true));
        services.set(IMcpGalleryManifestService, new SyncDescriptor(McpGalleryManifestService, undefined, true));
        services.set(IMcpGalleryService, new SyncDescriptor(McpGalleryService, undefined, true));
        services.set(IMcpManagementService, new SyncDescriptor(McpManagementService, undefined, true));

        // Telemetry
        const appenders: ITelemetryAppender[] = [];
        const isInternal = isInternalTelemetry(productService, configurationService);
        if (supportsTelemetry(productService, environmentService)) {
            if (productService.aiConfig?.ariaKey) {
                appenders.push(
                    new OneDataSystemAppender(
                        requestService,
                        isInternal,
                        'monacoworkbench',
                        null,
                        productService.aiConfig.ariaKey
                    )
                );
            }

            const config: ITelemetryServiceConfig = {
                appenders,
                sendErrorTelemetry: false,
                commonProperties: resolveCommonProperties(
                    release(),
                    hostname(),
                    process.arch,
                    productService.commit,
                    productService.version,
                    machineId,
                    sqmId,
                    devDeviceId,
                    isInternal,
                    productService.date
                ),
                piiPaths: getPiiPathsFromEnvironment(environmentService),
                userContentPaths: getUserContentPathsFromEnvironment(environmentService)
            };

            services.set(ITelemetryService, new SyncDescriptor(TelemetryService, [config], false));
        } else {
            services.set(ITelemetryService, NullTelemetryService);
        }

        return [new InstantiationService(services), appenders];
    }

    private allowWindowsUNCPath(path: string): string {
        if (isWindows) {
            const host = getUNCHost(path);
            if (host) {
                addUNCHostToAllowlist(host);
            }
        }

        return path;
    }

    private registerErrorHandler(logService: ILogService): void {
        // Install handler for unexpected errors
        setUnexpectedErrorHandler((error) => {
            const message = toErrorMessage(error, true);
            if (!message) {
                return;
            }

            logService.error(`[uncaught exception in CLI]: ${message}`);
        });

        // Handle unhandled errors that can occur
        process.on('uncaughtException', (err) => {
            if (!isSigPipeError(err)) {
                onUnexpectedError(err);
            }
        });
        process.on('unhandledRejection', (reason: unknown) => onUnexpectedError(reason));
    }

    private async doRun(
        environmentService: INativeEnvironmentService,
        fileService: IFileService,
        userDataProfilesService: IUserDataProfilesService,
        instantiationService: IInstantiationService
    ): Promise<void> {
        let profile: IUserDataProfile | undefined = undefined;
        if (environmentService.args.profile) {
            profile = userDataProfilesService.profiles.find((p) => p.name === environmentService.args.profile);
            if (!profile) {
                throw new Error(`Profile '${environmentService.args.profile}' not found.`);
            }
        }
        const profileLocation = (profile ?? userDataProfilesService.defaultProfile).extensionsResource;

        // List Extensions
        if (this.argv['list-extensions']) {
            return instantiationService
                .createInstance(ExtensionManagementCLI, [], new ConsoleLogger(LogLevel.Info, false))
                .listExtensions(!!this.argv['show-versions'], this.argv.category, profileLocation);
        }

        // Install Extension
        else if (this.argv['install-extension'] || this.argv['install-builtin-extension']) {
            const installOptions: InstallOptions = {
                isMachineScoped: !!this.argv['do-not-sync'],
                installPreReleaseVersion: !!this.argv['pre-release'],
                donotIncludePackAndDependencies: !!this.argv['do-not-include-pack-dependencies'],
                profileLocation
            };
            return instantiationService
                .createInstance(ExtensionManagementCLI, [], new ConsoleLogger(LogLevel.Info, false))
                .installExtensions(
                    this.asExtensionIdOrVSIX(this.argv['install-extension'] || []),
                    this.asExtensionIdOrVSIX(this.argv['install-builtin-extension'] || []),
                    installOptions,
                    !!this.argv.force
                );
        }

        // Uninstall Extension
        else if (this.argv['uninstall-extension']) {
            return instantiationService
                .createInstance(ExtensionManagementCLI, [], new ConsoleLogger(LogLevel.Info, false))
                .uninstallExtensions(
                    this.asExtensionIdOrVSIX(this.argv['uninstall-extension']),
                    !!this.argv.force,
                    profileLocation
                );
        } else if (this.argv['update-extensions']) {
            return instantiationService
                .createInstance(ExtensionManagementCLI, [], new ConsoleLogger(LogLevel.Info, false))
                .updateExtensions(profileLocation);
        }

        // Locate Extension
        else if (this.argv['locate-extension']) {
            return instantiationService
                .createInstance(ExtensionManagementCLI, [], new ConsoleLogger(LogLevel.Info, false))
                .locateExtension(this.argv['locate-extension']);
        }

        // Install MCP server
        else if (this.argv['add-mcp']) {
            return instantiationService
                .createInstance(McpManagementCli, new ConsoleLogger(LogLevel.Info, false))
                .addMcpDefinitions(this.argv['add-mcp']);
        }

        // Telemetry
        else if (this.argv.telemetry) {
            console.log(await buildTelemetryMessage(environmentService.appRoot, environmentService.extensionsPath));
        }
    }

    private asExtensionIdOrVSIX(inputs: string[]): (string | URI)[] {
        return inputs.map((input) =>
            /\.vsix$/i.test(input) ? URI.file(isAbsolute(input) ? input : join(cwd(), input)) : input
        );
    }
}

export async function main(argv: NativeParsedArgs): Promise<void> {
    const cliMain = new CliMain(argv);

    try {
        await cliMain.run();
    } finally {
        cliMain.dispose();
    }
}
