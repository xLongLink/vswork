/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import {
    CopilotImageGenerationEnabledSettingId,
    CopilotImageGenerationModelSettingId
} from '@vswork/agents/common/copilotCliConfig.js';
import { imageGenerationConfigurationProperties } from '@vswork/agents/common/imageGenerationConfiguration.js';
import { timeout } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/virtualScheduling/index.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationNode,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { FileUserDataProvider } from '@vswork/platform/userData/common/fileUserDataProvider.js';
import {
    IUserDataProfilesService,
    toUserDataProfile,
    UserDataProfilesService
} from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ConfigurationMigrationWorkbenchContribution } from '../../../../src/common/configuration.js';
import { WorkspaceService } from '../../../../src/services/configuration/browser/configurationService.js';
import { IConfigurationCache } from '../../../../src/services/configuration/common/configuration.js';
import { RemoteAgentService } from '../../../../src/services/remote/browser/remoteAgentService.js';
import { IRemoteAgentService } from '../../../../src/services/remote/common/remoteAgentService.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import { TextModelResolverService } from '../../../../src/services/textmodelResolver/common/textModelResolverService.js';
import { IUserDataProfileService } from '../../../../src/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../../../../src/services/userDataProfile/common/userDataProfileService.js';
import {
    TestEnvironmentService,
    TestTextFileService,
    workbenchInstantiationService
} from '../../../browser/workbenchTestServices.js';
import '../../../../src/contrib/chat/browser/agentSessionsConfiguration.js';

const configurationCache: IConfigurationCache = {
    needsCaching: () => false,
    read: () => Promise.resolve(''),
    write: async () => {},
    remove: async () => {}
};

suite('Image generation setting migration', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
    // Registration mutates the node's properties, so register a copy of the shared definitions.
    const imageGenerationConfiguration: IConfigurationNode = {
        id: 'imageGenerationSettingMigrationTest',
        type: 'object',
        properties: { ...imageGenerationConfigurationProperties }
    };

    let fileService: FileService;
    let configurationService: WorkspaceService;
    let defaultProfileSettings: URI;
    let currentProfileSettings: URI;

    suiteSetup(() => configurationRegistry.registerConfiguration(imageGenerationConfiguration));
    suiteTeardown(() => configurationRegistry.deregisterConfigurations([imageGenerationConfiguration]));

    setup(async () => {
        const logService = new NullLogService();
        const root = URI.file('tests').with({ scheme: 'vscode-tests' });
        fileService = disposables.add(new FileService(logService));
        const fileSystemProvider = disposables.add(new InMemoryFileSystemProvider());
        disposables.add(fileService.registerProvider(root.scheme, fileSystemProvider));

        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const remoteAgentService = disposables.add(instantiationService.createInstance(RemoteAgentService));
        instantiationService.stub(IRemoteAgentService, remoteAgentService);
        const uriIdentityService = disposables.add(new UriIdentityService(fileService));
        const userDataProfilesService = instantiationService.stub(
            IUserDataProfilesService,
            disposables.add(
                new UserDataProfilesService(TestEnvironmentService, fileService, uriIdentityService, logService)
            )
        );
        disposables.add(
            fileService.registerProvider(
                Schemas.vscodeUserData,
                disposables.add(
                    new FileUserDataProvider(
                        root.scheme,
                        fileSystemProvider,
                        Schemas.vscodeUserData,
                        userDataProfilesService,
                        uriIdentityService,
                        logService
                    )
                )
            )
        );
        const customProfile = toUserDataProfile(
            'custom',
            'custom',
            joinPath(TestEnvironmentService.userRoamingDataHome, 'profiles', 'custom'),
            joinPath(TestEnvironmentService.cacheHome, 'profilesCache')
        );
        const userDataProfileService = instantiationService.stub(
            IUserDataProfileService,
            disposables.add(new UserDataProfileService(customProfile))
        );
        configurationService = disposables.add(
            new WorkspaceService(
                { configurationCache },
                TestEnvironmentService,
                userDataProfileService,
                userDataProfilesService,
                fileService,
                remoteAgentService,
                uriIdentityService,
                logService,
                new NullPolicyService()
            )
        );
        instantiationService.stub(IFileService, fileService);
        instantiationService.stub(IWorkspaceContextService, configurationService);
        instantiationService.stub(IConfigurationService, configurationService);

        defaultProfileSettings = userDataProfilesService.defaultProfile.settingsResource;
        currentProfileSettings = customProfile.settingsResource;
        await fileService.writeFile(
            defaultProfileSettings,
            VSBuffer.fromString(JSON.stringify({ [CopilotImageGenerationEnabledSettingId]: true }))
        );
        await fileService.writeFile(currentProfileSettings, VSBuffer.fromString('{}'));
        await configurationService.initialize({ id: 'empty' });
        instantiationService.stub(
            ITextFileService,
            disposables.add(instantiationService.createInstance(TestTextFileService))
        );
        instantiationService.stub(
            ITextModelService,
            disposables.add(instantiationService.createInstance(TextModelResolverService))
        );
        configurationService.acquireInstantiationService(instantiationService);
    });

    test('migrates the legacy setting in the default profile settings while another profile is active', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            disposables.add(
                new ConfigurationMigrationWorkbenchContribution(configurationService, configurationService)
            );
            // Virtual time advances only after pending microtasks settle, so the migration's writes finish first.
            await timeout(1000);

            const readSettings = async (resource: URI): Promise<unknown> =>
                JSON.parse((await fileService.readFile(resource)).value.toString());
            assert.deepStrictEqual(
                {
                    defaultProfile: await readSettings(defaultProfileSettings),
                    currentProfile: await readSettings(currentProfileSettings),
                    model: configurationService.getValue(CopilotImageGenerationModelSettingId)
                },
                {
                    defaultProfile: { [CopilotImageGenerationModelSettingId]: 'gpt-image-2.5-flare' },
                    currentProfile: {},
                    model: 'gpt-image-2.5-flare'
                }
            );
        }));
});
