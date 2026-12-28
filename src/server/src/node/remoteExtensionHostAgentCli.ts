/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getErrorMessage } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isAbsolute, join } from '@vswork/core/common/path.js';
import { isWindows } from '@vswork/core/common/platform.js';
import { cwd } from '@vswork/core/common/process.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { addUNCHostToAllowlist, disableUNCAccessRestrictions } from '@vswork/core/node/unc.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ConfigurationService } from '@vswork/platform/configuration/common/configurationService.js';
import { IDownloadService } from '@vswork/platform/download/common/download.js';
import { DownloadService } from '@vswork/platform/download/common/downloadService.js';
import { buildHelpMessage, buildVersionMessage, OptionDescriptions } from '@vswork/platform/environment/node/argv.js';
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
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { DiskFileSystemProvider } from '@vswork/platform/files/node/diskFileSystemProvider.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { InstantiationService } from '@vswork/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { NativeLanguagePackService } from '@vswork/platform/languagePacks/node/languagePacks.js';
import { ConsoleLogger, getLogLevel, ILoggerService, ILogService } from '@vswork/platform/log/common/log.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import { LoggerService } from '@vswork/platform/log/node/loggerService.js';
import { NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import product from '@vswork/platform/product/common/product.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { RequestService } from '@vswork/platform/request/node/requestService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { ServerUserDataProfilesService } from '@vswork/platform/userDataProfile/node/userDataProfile.js';

import { ExtensionsScannerService } from './extensionsScannerService.js';
import {
    getRedactedServerParsedArgs,
    IServerEnvironmentService,
    ServerEnvironmentService,
    ServerParsedArgs
} from './serverEnvironmentService.js';

class CliMain extends Disposable {
    constructor(
        private readonly args: ServerParsedArgs,
        private readonly remoteDataFolder: string
    ) {
        super();

        this.registerListeners();
    }

    private registerListeners(): void {
        process.once('exit', () => this.dispose()); // Dispose on exit
    }

    async run(): Promise<void> {
        const instantiationService = await this.initServices();
        await instantiationService.invokeFunction(async (accessor) => {
            const configurationService = accessor.get(IConfigurationService);
            const logService = accessor.get(ILogService);
            const productService = accessor.get(IProductService);

            // On Windows, configure the UNC allow list based on settings
            if (isWindows) {
                if (configurationService.getValue('security.restrictUNCAccess') === false) {
                    disableUNCAccessRestrictions();
                } else {
                    addUNCHostToAllowlist(configurationService.getValue('security.allowedUNCHosts'));
                }
            }

            try {
                await this.doRun(
                    instantiationService.createInstance(
                        ExtensionManagementCLI,
                        productService.extensionsForceVersionByQuality ?? [],
                        new ConsoleLogger(logService.getLevel(), false)
                    )
                );
            } catch (error) {
                logService.error(error instanceof Error ? error : String(error));
                console.error(getErrorMessage(error));
                throw error;
            }
        });
    }

    private async initServices(): Promise<IInstantiationService> {
        const services = new ServiceCollection();

        const productService = { _serviceBrand: undefined, ...product };
        services.set(IProductService, productService);

        const environmentService = new ServerEnvironmentService(this.args, productService);
        services.set(IServerEnvironmentService, environmentService);

        const loggerService = new LoggerService(getLogLevel(environmentService), environmentService.logsHome);
        services.set(ILoggerService, loggerService);

        const logService = new LogService(
            this._register(loggerService.createLogger('remoteCLI', { name: localize('remotecli', 'Remote CLI') }))
        );
        services.set(ILogService, logService);
        logService.trace(`Remote configuration data at ${this.remoteDataFolder}`);
        logService.trace('process arguments:', getRedactedServerParsedArgs(this.args));

        // Files
        const fileService = this._register(new FileService(logService));
        services.set(IFileService, fileService);
        fileService.registerProvider(Schemas.file, this._register(new DiskFileSystemProvider(logService)));

        const uriIdentityService = new UriIdentityService(fileService);
        services.set(IUriIdentityService, uriIdentityService);

        // User Data Profiles
        const userDataProfilesService = this._register(
            new ServerUserDataProfilesService(uriIdentityService, environmentService, fileService, logService)
        );
        services.set(IUserDataProfilesService, userDataProfilesService);

        // Configuration
        const configurationService = this._register(
            new ConfigurationService(
                userDataProfilesService.defaultProfile.settingsResource,
                fileService,
                new NullPolicyService(),
                logService
            )
        );
        services.set(IConfigurationService, configurationService);

        // Initialize
        await Promise.all([configurationService.initialize(), userDataProfilesService.init()]);

        services.set(IRequestService, new SyncDescriptor(RequestService, ['remote']));
        services.set(IDownloadService, new SyncDescriptor(DownloadService));
        services.set(ITelemetryService, NullTelemetryService);
        services.set(IExtensionGalleryManifestService, new SyncDescriptor(ExtensionGalleryManifestService));
        services.set(IExtensionGalleryService, new SyncDescriptor(ExtensionGalleryServiceWithNoStorageService));
        services.set(IExtensionsProfileScannerService, new SyncDescriptor(ExtensionsProfileScannerService));
        services.set(IExtensionsScannerService, new SyncDescriptor(ExtensionsScannerService));
        services.set(IExtensionSignatureVerificationService, new SyncDescriptor(ExtensionSignatureVerificationService));
        services.set(IAllowedExtensionsService, new SyncDescriptor(AllowedExtensionsService));
        services.set(INativeServerExtensionManagementService, new SyncDescriptor(ExtensionManagementService));
        services.set(ILanguagePackService, new SyncDescriptor(NativeLanguagePackService));

        return new InstantiationService(services);
    }

    private async doRun(extensionManagementCLI: ExtensionManagementCLI): Promise<void> {
        // List Extensions
        if (this.args['list-extensions']) {
            return extensionManagementCLI.listExtensions(!!this.args['show-versions'], this.args.category);
        }

        // Install Extension
        else if (this.args['install-extension'] || this.args['install-builtin-extension']) {
            const installOptions: InstallOptions = {
                isMachineScoped: !!this.args['do-not-sync'],
                installPreReleaseVersion: !!this.args['pre-release'],
                donotIncludePackAndDependencies: !!this.args['do-not-include-pack-dependencies']
            };
            return extensionManagementCLI.installExtensions(
                this.asExtensionIdOrVSIX(this.args['install-extension'] || []),
                this.asExtensionIdOrVSIX(this.args['install-builtin-extension'] || []),
                installOptions,
                !!this.args.force
            );
        }

        // Uninstall Extension
        else if (this.args['uninstall-extension']) {
            return extensionManagementCLI.uninstallExtensions(
                this.asExtensionIdOrVSIX(this.args['uninstall-extension']),
                !!this.args.force
            );
        }

        // Update the installed extensions
        else if (this.args['update-extensions']) {
            return extensionManagementCLI.updateExtensions();
        }

        // Locate Extension
        else if (this.args['locate-extension']) {
            return extensionManagementCLI.locateExtension(this.args['locate-extension']);
        }
    }

    private asExtensionIdOrVSIX(inputs: string[]): (string | URI)[] {
        return inputs.map((input) =>
            /\.vsix$/i.test(input) ? URI.file(isAbsolute(input) ? input : join(cwd(), input)) : input
        );
    }
}

function eventuallyExit(code: number): void {
    setTimeout(() => process.exit(code), 0);
}

export async function run(
    args: ServerParsedArgs,
    REMOTE_DATA_FOLDER: string,
    optionDescriptions: OptionDescriptions<ServerParsedArgs>
): Promise<void> {
    if (args.help) {
        const executable = product.serverApplicationName + (isWindows ? '.cmd' : '');
        console.log(
            buildHelpMessage(product.nameLong, executable, product.version, optionDescriptions, {
                noInputFiles: true,
                noPipe: true
            })
        );
        return;
    }

    // Version Info
    if (args.version) {
        console.log(buildVersionMessage(product.version, product.commit));
        return;
    }

    const cliMain = new CliMain(args, REMOTE_DATA_FOLDER);
    try {
        await cliMain.run();
        eventuallyExit(0);
    } catch {
        eventuallyExit(1);
    } finally {
        cliMain.dispose();
    }
}
