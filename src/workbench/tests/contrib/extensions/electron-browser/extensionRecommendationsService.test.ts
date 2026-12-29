/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { IPager } from '@vswork/core/common/paging.js';
import { platform } from '@vswork/core/common/platform.js';
import { arch } from '@vswork/core/common/process.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import {
    ExtensionGalleryManifestStatus,
    IExtensionGalleryManifestService
} from '@vswork/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionGalleryService } from '@vswork/platform/extensionManagement/common/extensionGalleryService.js';
import {
    getTargetPlatform,
    IExtensionGalleryService,
    IExtensionManagementService,
    IExtensionTipsService,
    IGalleryExtension
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { IExtensionRecommendationNotificationService } from '@vswork/platform/extensionRecommendations/common/extensionRecommendations.js';
import { ExtensionType } from '@vswork/platform/extensions/common/extensions.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { IMeteredConnectionService } from '@vswork/platform/meteredConnection/common/meteredConnection.js';
import {
    INotificationService,
    IPromptChoice,
    IPromptOptions,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IUpdateService, State } from '@vswork/platform/update/common/update.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';
import { IURLService } from '@vswork/platform/url/common/url.js';
import { NativeURLService } from '@vswork/platform/url/common/urlService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import * as sinon from 'sinon';

import { ExtensionRecommendationNotificationService } from '../../../../src/contrib/extensions/browser/extensionRecommendationNotificationService.js';
import { ExtensionRecommendationsService } from '../../../../src/contrib/extensions/browser/extensionRecommendationsService.js';
import { ExtensionsWorkbenchService } from '../../../../src/contrib/extensions/browser/extensionsWorkbenchService.js';
import { ConfigurationKey, IExtensionsWorkbenchService } from '../../../../src/contrib/extensions/common/extensions.js';
import { NoOpWorkspaceTagsService } from '../../../../src/contrib/tags/browser/workspaceTagsService.js';
import { IWorkspaceTagsService } from '../../../../src/contrib/tags/common/workspaceTags.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import {
    IWorkbenchExtensionEnablementService,
    IWorkbenchExtensionManagementService
} from '../../../../src/services/extensionManagement/common/extensionManagement.js';
import { ExtensionIgnoredRecommendationsService } from '../../../../src/services/extensionRecommendations/common/extensionIgnoredRecommendationsService.js';
import { IExtensionIgnoredRecommendationsService } from '../../../../src/services/extensionRecommendations/common/extensionRecommendations.js';
import {
    IWorkspaceExtensionsConfigService,
    WorkspaceExtensionsConfigService
} from '../../../../src/services/extensionRecommendations/common/workspaceExtensionsConfig.js';
import { IExtensionService } from '../../../../src/services/extensions/common/extensions.js';
import { ILifecycleService } from '../../../../src/services/lifecycle/common/lifecycle.js';
import { TestLifecycleService } from '../../../browser/workbenchTestServices.js';
import { TestContextService, TestProductService, TestStorageService } from '../../../common/workbenchTestServices.js';
import { TestExtensionTipsService, TestSharedProcessService } from '../../../electron-browser/workbenchTestServices.js';
import { TestExtensionEnablementService } from '../../../services/extensionManagement/browser/extensionEnablementService.test.js';
import { aGalleryExtension } from './extensionFixtures.js';

const ROOT = URI.file('tests').with({ scheme: 'vscode-tests' });

const mockExtensionGallery: IGalleryExtension[] = [
    aGalleryExtension(
        'MockExtension1',
        {
            displayName: 'Mock Extension 1',
            version: '1.5',
            publisherId: 'mockPublisher1Id',
            publisher: 'mockPublisher1',
            publisherDisplayName: 'Mock Publisher 1',
            description: 'Mock Description',
            installCount: 1000,
            rating: 4,
            ratingCount: 100
        },
        { dependencies: ['pub.1'] },
        {
            manifest: { uri: 'uri:manifest', fallbackUri: 'fallback:manifest' },
            readme: { uri: 'uri:readme', fallbackUri: 'fallback:readme' },
            changelog: { uri: 'uri:changelog', fallbackUri: 'fallback:changlog' },
            download: { uri: 'uri:download', fallbackUri: 'fallback:download' },
            icon: { uri: 'uri:icon', fallbackUri: 'fallback:icon' },
            license: { uri: 'uri:license', fallbackUri: 'fallback:license' },
            repository: { uri: 'uri:repository', fallbackUri: 'fallback:repository' },
            signature: { uri: 'uri:signature', fallbackUri: 'fallback:signature' },
            coreTranslations: []
        }
    ),
    aGalleryExtension(
        'MockExtension2',
        {
            displayName: 'Mock Extension 2',
            version: '1.5',
            publisherId: 'mockPublisher2Id',
            publisher: 'mockPublisher2',
            publisherDisplayName: 'Mock Publisher 2',
            description: 'Mock Description',
            installCount: 1000,
            rating: 4,
            ratingCount: 100
        },
        { dependencies: ['pub.1', 'pub.2'] },
        {
            manifest: { uri: 'uri:manifest', fallbackUri: 'fallback:manifest' },
            readme: { uri: 'uri:readme', fallbackUri: 'fallback:readme' },
            changelog: { uri: 'uri:changelog', fallbackUri: 'fallback:changlog' },
            download: { uri: 'uri:download', fallbackUri: 'fallback:download' },
            icon: { uri: 'uri:icon', fallbackUri: 'fallback:icon' },
            license: { uri: 'uri:license', fallbackUri: 'fallback:license' },
            repository: { uri: 'uri:repository', fallbackUri: 'fallback:repository' },
            signature: { uri: 'uri:signature', fallbackUri: 'fallback:signature' },
            coreTranslations: []
        }
    )
];

const mockExtensionLocal = [
    {
        type: ExtensionType.User,
        identifier: mockExtensionGallery[0].identifier,
        manifest: {
            name: mockExtensionGallery[0].name,
            publisher: mockExtensionGallery[0].publisher,
            version: mockExtensionGallery[0].version
        },
        metadata: null,
        path: 'somepath',
        readmeUrl: 'some readmeUrl',
        changelogUrl: 'some changelogUrl'
    },
    {
        type: ExtensionType.User,
        identifier: mockExtensionGallery[1].identifier,
        manifest: {
            name: mockExtensionGallery[1].name,
            publisher: mockExtensionGallery[1].publisher,
            version: mockExtensionGallery[1].version
        },
        metadata: null,
        path: 'somepath',
        readmeUrl: 'some readmeUrl',
        changelogUrl: 'some changelogUrl'
    }
];

const mockTestData = {
    recommendedExtensions: [
        'mockPublisher1.mockExtension1',
        'MOCKPUBLISHER2.mockextension2',
        'badlyformattedextension',
        'MOCKPUBLISHER2.mockextension2',
        'unknown.extension'
    ],
    validRecommendedExtensions: ['mockPublisher1.mockExtension1', 'MOCKPUBLISHER2.mockextension2']
};

function aPage<T>(...objects: T[]): IPager<T> {
    return { firstPage: objects, total: objects.length, pageSize: objects.length, getPage: () => null! };
}

suite('ExtensionRecommendationsService Test', () => {
    let disposableStore: DisposableStore;
    let workspaceService: IWorkspaceContextService;
    let instantiationService: TestInstantiationService;
    let testConfigurationService: TestConfigurationService;
    let testObject: ExtensionRecommendationsService;
    let prompted: boolean;
    let promptedEmitter: Emitter<void>;
    let onModelAddedEvent: Emitter<ITextModel>;

    teardown(async () => {
        disposableStore.dispose();
        await timeout(0); // allow for async disposables to complete
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        disposableStore = new DisposableStore();
        instantiationService = disposableStore.add(new TestInstantiationService());
        promptedEmitter = disposableStore.add(new Emitter<void>());
        instantiationService.stub(IExtensionGalleryService, ExtensionGalleryService);
        instantiationService.stub(IExtensionGalleryManifestService, {
            onDidChangeExtensionGalleryManifest: Event.None,
            onDidChangeExtensionGalleryManifestStatus: Event.None,
            extensionGalleryManifestStatus: ExtensionGalleryManifestStatus.Unavailable,
            getExtensionGalleryManifest() {
                return Promise.resolve(null);
            }
        });
        instantiationService.stub(ISharedProcessService, TestSharedProcessService);
        instantiationService.stub(ILifecycleService, disposableStore.add(new TestLifecycleService()));
        testConfigurationService = new TestConfigurationService();
        instantiationService.stub(IConfigurationService, testConfigurationService);
        instantiationService.stub(IProductService, TestProductService);
        instantiationService.stub(ILogService, NullLogService);
        const fileService = new FileService(instantiationService.get(ILogService));
        instantiationService.stub(IFileService, disposableStore.add(fileService));
        const fileSystemProvider = disposableStore.add(new InMemoryFileSystemProvider());
        disposableStore.add(fileService.registerProvider(ROOT.scheme, fileSystemProvider));
        instantiationService.stub(
            IUriIdentityService,
            disposableStore.add(new UriIdentityService(instantiationService.get(IFileService)))
        );
        instantiationService.stub(INotificationService, new TestNotificationService());
        instantiationService.stub(IContextKeyService, new MockContextKeyService());
        instantiationService.stub(IWorkbenchExtensionManagementService, {
            onInstallExtension: Event.None,
            onDidInstallExtensions: Event.None,
            onUninstallExtension: Event.None,
            onDidUninstallExtension: Event.None,
            onDidUpdateExtensionMetadata: Event.None,
            onDidChangeProfile: Event.None,
            onProfileAwareDidInstallExtensions: Event.None,
            getInstalled() {
                return Promise.resolve([]);
            },
            canInstall() {
                return Promise.resolve(true);
            },
            getExtensionsControlManifest() {
                return Promise.resolve({ malicious: [], deprecated: {}, search: [], publisherMapping: {} });
            },
            getTargetPlatform() {
                return asPromise(() => {
                    return getTargetPlatform(platform, arch);
                });
            }
        });
        instantiationService.stub(IExtensionService, {
            onDidChangeExtensions: Event.None,
            extensions: [],
            whenInstalledExtensionsRegistered() {
                return Promise.resolve(true);
            }
        });
        instantiationService.stub(
            IWorkbenchExtensionEnablementService,
            disposableStore.add(new TestExtensionEnablementService(instantiationService))
        );
        instantiationService.stub(ITelemetryService, NullTelemetryService);
        instantiationService.stub(IURLService, NativeURLService);
        instantiationService.stub(IWorkspaceTagsService, new NoOpWorkspaceTagsService());
        instantiationService.stub(IStorageService, disposableStore.add(new TestStorageService()));
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(IEditorService, { editors: [] });
        instantiationService.stub(IProductService, {
            extensionRecommendations: {
                'ms-python.python': { onFileOpen: [{ pathGlob: '{**/*.py}', important: true }] },
                'ms-vscode.PowerShell': { onFileOpen: [{ pathGlob: '{**/*.ps,**/*.ps1}', important: true }] },
                'ms-dotnettools.csharp': {
                    onFileOpen: [
                        {
                            pathGlob:
                                '{**/*.cs,**/project.json,**/global.json,**/*.csproj,**/*.sln,**/appsettings.json}'
                        }
                    ]
                },
                'msjsdiag.debugger-for-chrome': {
                    onFileOpen: [
                        { pathGlob: '{**/*.ts,**/*.tsx,**/*.js,**/*.jsx,**/*.es6,**/*.mjs,**/*.cjs,**/.babelrc}' }
                    ]
                },
                'lukehoban.Go': { onFileOpen: [{ pathGlob: '**/*.go' }] }
            }
        });

        instantiationService.stub(IUpdateService, { onStateChange: Event.None, state: State.Uninitialized });
        instantiationService.stub(IMeteredConnectionService, {
            isConnectionMetered: false,
            onDidChangeIsConnectionMetered: Event.None
        });
        instantiationService.set(
            IExtensionsWorkbenchService,
            disposableStore.add(instantiationService.createInstance(ExtensionsWorkbenchService))
        );
        instantiationService.stub(
            IExtensionTipsService,
            disposableStore.add(instantiationService.createInstance(TestExtensionTipsService))
        );

        onModelAddedEvent = new Emitter<ITextModel>();

        instantiationService.stub(IEnvironmentService, {});
        instantiationService.stubPromise(IExtensionManagementService, 'getInstalled', []);
        instantiationService.stub(IExtensionGalleryService, 'isEnabled', true);
        instantiationService.stubPromise(
            IExtensionGalleryService,
            'query',
            aPage<IGalleryExtension>(...mockExtensionGallery)
        );
        instantiationService.stubPromise(IExtensionGalleryService, 'getExtensions', mockExtensionGallery);

        prompted = false;

        class TestNotificationService2 extends TestNotificationService {
            public override prompt(
                severity: Severity,
                message: string,
                choices: IPromptChoice[],
                options?: IPromptOptions
            ) {
                prompted = true;
                promptedEmitter.fire();
                return super.prompt(severity, message, choices, options);
            }
        }

        instantiationService.stub(INotificationService, new TestNotificationService2());

        void testConfigurationService.setUserConfiguration(ConfigurationKey, { ignoreRecommendations: false });
        instantiationService.stub(IModelService, {
            getModels() {
                return [];
            },
            onModelAdded: onModelAddedEvent.event
        });
    });

    function setUpFolderWorkspace(
        folderName: string,
        recommendedExtensions: string[],
        ignoredRecommendations: string[] = []
    ): Promise<void> {
        return setUpFolder(folderName, recommendedExtensions, ignoredRecommendations);
    }

    async function setUpFolder(
        folderName: string,
        recommendedExtensions: string[],
        ignoredRecommendations: string[] = []
    ): Promise<void> {
        const fileService = instantiationService.get(IFileService);
        const folderDir = joinPath(ROOT, folderName);
        const workspaceSettingsDir = joinPath(folderDir, '.vscode');
        await fileService.createFolder(workspaceSettingsDir);
        const configPath = joinPath(workspaceSettingsDir, 'extensions.json');
        await fileService.writeFile(
            configPath,
            VSBuffer.fromString(
                JSON.stringify(
                    { recommendations: recommendedExtensions, unwantedRecommendations: ignoredRecommendations },
                    null,
                    '\t'
                )
            )
        );

        const myWorkspace = testWorkspace(folderDir);

        instantiationService.stub(IFileService, fileService);
        workspaceService = new TestContextService(myWorkspace);
        instantiationService.stub(IWorkspaceContextService, workspaceService);
        instantiationService.stub(
            IWorkspaceExtensionsConfigService,
            disposableStore.add(instantiationService.createInstance(WorkspaceExtensionsConfigService))
        );
        instantiationService.stub(
            IExtensionIgnoredRecommendationsService,
            disposableStore.add(instantiationService.createInstance(ExtensionIgnoredRecommendationsService))
        );
        instantiationService.stub(
            IExtensionRecommendationNotificationService,
            disposableStore.add(instantiationService.createInstance(ExtensionRecommendationNotificationService))
        );
    }

    function testNoPromptForValidRecommendations(recommendations: string[]) {
        return setUpFolderWorkspace('myFolder', recommendations).then(() => {
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
            return testObject.activationPromise.then(() => {
                assert.strictEqual(
                    Object.keys(testObject.getAllRecommendationsWithReason()).length,
                    recommendations.length
                );
                assert.ok(!prompted);
            });
        });
    }

    function testNoPromptOrRecommendationsForValidRecommendations(_recommendations: string[]) {
        return setUpFolderWorkspace('myFolder', mockTestData.validRecommendedExtensions).then(() => {
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
            assert.ok(!prompted);

            return testObject.getWorkspaceRecommendations().then(() => {
                assert.strictEqual(Object.keys(testObject.getAllRecommendationsWithReason()).length, 0);
                assert.ok(!prompted);
            });
        });
    }

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations when galleryService is absent', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const galleryQuerySpy = sinon.spy();
            instantiationService.stub(IExtensionGalleryService, { query: galleryQuerySpy, isEnabled: () => false });

            return testNoPromptOrRecommendationsForValidRecommendations(mockTestData.validRecommendedExtensions).then(
                () => assert.ok(galleryQuerySpy.notCalled)
            );
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations during extension development', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            instantiationService.stub(IEnvironmentService, {
                extensionDevelopmentLocationURI: [URI.file('/folder/file')],
                isExtensionDevelopment: true
            });
            return testNoPromptOrRecommendationsForValidRecommendations(mockTestData.validRecommendedExtensions);
        }));

    test('ExtensionRecommendationsService: No workspace recommendations or prompts when extensions.json has empty array', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            return testNoPromptForValidRecommendations([]);
        }));

    test('ExtensionRecommendationsService: Prompt for valid workspace recommendations', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            await setUpFolderWorkspace('myFolder', mockTestData.recommendedExtensions);
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));

            await Event.toPromise(promptedEmitter.event);
            const recommendations = Object.keys(testObject.getAllRecommendationsWithReason());
            const expected = [...mockTestData.validRecommendedExtensions, 'unknown.extension'];
            assert.strictEqual(recommendations.length, expected.length);
            expected.forEach((x) => {
                assert.strictEqual(recommendations.indexOf(x.toLowerCase()) > -1, true);
            });
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations if they are already installed', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            instantiationService.stubPromise(IExtensionManagementService, 'getInstalled', mockExtensionLocal);
            return testNoPromptForValidRecommendations(mockTestData.validRecommendedExtensions);
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations with casing mismatch if they are already installed', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            instantiationService.stubPromise(IExtensionManagementService, 'getInstalled', mockExtensionLocal);
            return testNoPromptForValidRecommendations(
                mockTestData.validRecommendedExtensions.map((x) => x.toUpperCase())
            );
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations if ignoreRecommendations is set', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            void testConfigurationService.setUserConfiguration(ConfigurationKey, { ignoreRecommendations: true });
            return testNoPromptForValidRecommendations(mockTestData.validRecommendedExtensions);
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations if showRecommendationsOnlyOnDemand is set', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            void testConfigurationService.setUserConfiguration(ConfigurationKey, {
                showRecommendationsOnlyOnDemand: true
            });
            return setUpFolderWorkspace('myFolder', mockTestData.validRecommendedExtensions).then(() => {
                testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
                return testObject.activationPromise.then(() => {
                    assert.ok(!prompted);
                });
            });
        }));

    test('ExtensionRecommendationsService: No Prompt for valid workspace recommendations if ignoreRecommendations is set for current workspace', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/workspaceRecommendationsIgnore',
                    true,
                    StorageScope.WORKSPACE,
                    StorageTarget.MACHINE
                );
            return testNoPromptForValidRecommendations(mockTestData.validRecommendedExtensions);
        }));

    test('ExtensionRecommendationsService: No Recommendations of globally ignored recommendations', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/workspaceRecommendationsIgnore',
                    true,
                    StorageScope.WORKSPACE,
                    StorageTarget.MACHINE
                );
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/recommendations',
                    '["ms-dotnettools.csharp", "ms-python.python", "ms-vscode.vscode-typescript-tslint-plugin"]',
                    StorageScope.PROFILE,
                    StorageTarget.MACHINE
                );
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/ignored_recommendations',
                    '["ms-dotnettools.csharp", "mockpublisher2.mockextension2"]',
                    StorageScope.PROFILE,
                    StorageTarget.MACHINE
                );

            return setUpFolderWorkspace('myFolder', mockTestData.validRecommendedExtensions).then(() => {
                testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
                return testObject.activationPromise.then(() => {
                    const recommendations = testObject.getAllRecommendationsWithReason();
                    assert.ok(!recommendations['ms-dotnettools.csharp']); // stored recommendation that has been globally ignored
                    assert.ok(recommendations['ms-python.python']); // stored recommendation
                    assert.ok(recommendations['mockpublisher1.mockextension1']); // workspace recommendation
                    assert.ok(!recommendations['mockpublisher2.mockextension2']); // workspace recommendation that has been globally ignored
                });
            });
        }));

    test('ExtensionRecommendationsService: No Recommendations of workspace ignored recommendations', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const ignoredRecommendations = ['ms-dotnettools.csharp', 'mockpublisher2.mockextension2']; // ignore a stored recommendation and a workspace recommendation.
            const storedRecommendations = '["ms-dotnettools.csharp", "ms-python.python"]';
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/workspaceRecommendationsIgnore',
                    true,
                    StorageScope.WORKSPACE,
                    StorageTarget.MACHINE
                );
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/recommendations',
                    storedRecommendations,
                    StorageScope.PROFILE,
                    StorageTarget.MACHINE
                );

            return setUpFolderWorkspace(
                'myFolder',
                mockTestData.validRecommendedExtensions,
                ignoredRecommendations
            ).then(() => {
                testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
                return testObject.activationPromise.then(() => {
                    const recommendations = testObject.getAllRecommendationsWithReason();
                    assert.ok(!recommendations['ms-dotnettools.csharp']); // stored recommendation that has been workspace ignored
                    assert.ok(recommendations['ms-python.python']); // stored recommendation
                    assert.ok(recommendations['mockpublisher1.mockextension1']); // workspace recommendation
                    assert.ok(!recommendations['mockpublisher2.mockextension2']); // workspace recommendation that has been workspace ignored
                });
            });
        }));

    test('ExtensionRecommendationsService: Able to retrieve collection of all ignored recommendations', async () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const storageService = instantiationService.get(IStorageService);
            const workspaceIgnoredRecommendations = ['ms-dotnettools.csharp']; // ignore a stored recommendation and a workspace recommendation.
            const storedRecommendations = '["ms-dotnettools.csharp", "ms-python.python"]';
            const globallyIgnoredRecommendations = '["mockpublisher2.mockextension2"]'; // ignore a workspace recommendation.
            storageService.store(
                'extensionsAssistant/workspaceRecommendationsIgnore',
                true,
                StorageScope.WORKSPACE,
                StorageTarget.MACHINE
            );
            storageService.store(
                'extensionsAssistant/recommendations',
                storedRecommendations,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );
            storageService.store(
                'extensionsAssistant/ignored_recommendations',
                globallyIgnoredRecommendations,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );

            await setUpFolderWorkspace(
                'myFolder',
                mockTestData.validRecommendedExtensions,
                workspaceIgnoredRecommendations
            );
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
            await testObject.activationPromise;

            const recommendations = testObject.getAllRecommendationsWithReason();
            assert.deepStrictEqual(Object.keys(recommendations), ['ms-python.python', 'mockpublisher1.mockextension1']);
        }));

    test('ExtensionRecommendationsService: Able to dynamically ignore/unignore global recommendations', async () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const storageService = instantiationService.get(IStorageService);

            const storedRecommendations = '["ms-dotnettools.csharp", "ms-python.python"]';
            const globallyIgnoredRecommendations = '["mockpublisher2.mockextension2"]'; // ignore a workspace recommendation.
            storageService.store(
                'extensionsAssistant/workspaceRecommendationsIgnore',
                true,
                StorageScope.WORKSPACE,
                StorageTarget.MACHINE
            );
            storageService.store(
                'extensionsAssistant/recommendations',
                storedRecommendations,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );
            storageService.store(
                'extensionsAssistant/ignored_recommendations',
                globallyIgnoredRecommendations,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );

            await setUpFolderWorkspace('myFolder', mockTestData.validRecommendedExtensions);
            const extensionIgnoredRecommendationsService = instantiationService.get(
                IExtensionIgnoredRecommendationsService
            );
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
            await testObject.activationPromise;

            let recommendations = testObject.getAllRecommendationsWithReason();
            assert.ok(recommendations['ms-python.python']);
            assert.ok(recommendations['mockpublisher1.mockextension1']);
            assert.ok(!recommendations['mockpublisher2.mockextension2']);

            extensionIgnoredRecommendationsService.toggleGlobalIgnoredRecommendation(
                'mockpublisher1.mockextension1',
                true
            );

            recommendations = testObject.getAllRecommendationsWithReason();
            assert.ok(recommendations['ms-python.python']);
            assert.ok(!recommendations['mockpublisher1.mockextension1']);
            assert.ok(!recommendations['mockpublisher2.mockextension2']);

            extensionIgnoredRecommendationsService.toggleGlobalIgnoredRecommendation(
                'mockpublisher1.mockextension1',
                false
            );

            recommendations = testObject.getAllRecommendationsWithReason();
            assert.ok(recommendations['ms-python.python']);
            assert.ok(recommendations['mockpublisher1.mockextension1']);
            assert.ok(!recommendations['mockpublisher2.mockextension2']);
        }));

    test('test global extensions are modified and recommendation change event is fired when an extension is ignored', async () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const storageService = instantiationService.get(IStorageService);
            const changeHandlerTarget = sinon.spy();
            const ignoredExtensionId = 'Some.Extension';

            storageService.store(
                'extensionsAssistant/workspaceRecommendationsIgnore',
                true,
                StorageScope.WORKSPACE,
                StorageTarget.MACHINE
            );
            storageService.store(
                'extensionsAssistant/ignored_recommendations',
                '["ms-vscode.vscode"]',
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );

            await setUpFolderWorkspace('myFolder', []);
            testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
            const extensionIgnoredRecommendationsService = instantiationService.get(
                IExtensionIgnoredRecommendationsService
            );
            disposableStore.add(
                extensionIgnoredRecommendationsService.onDidChangeGlobalIgnoredRecommendation(changeHandlerTarget)
            );
            extensionIgnoredRecommendationsService.toggleGlobalIgnoredRecommendation(ignoredExtensionId, true);
            await testObject.activationPromise;

            assert.ok(changeHandlerTarget.calledOnce);
            assert.ok(
                changeHandlerTarget
                    .getCall(0)
                    .calledWithMatch({ extensionId: ignoredExtensionId.toLowerCase(), isRecommended: false })
            );
        }));

    test('ExtensionRecommendationsService: Get file based recommendations from storage (old format)', () =>
        runWithFakedTimers<void>({ useFakeTimers: true }, async () => {
            const storedRecommendations =
                '["ms-dotnettools.csharp", "ms-python.python", "ms-vscode.vscode-typescript-tslint-plugin"]';
            instantiationService
                .get(IStorageService)
                .store(
                    'extensionsAssistant/recommendations',
                    storedRecommendations,
                    StorageScope.PROFILE,
                    StorageTarget.MACHINE
                );

            return setUpFolderWorkspace('myFolder', []).then(() => {
                testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
                return testObject.activationPromise.then(() => {
                    const recommendations = testObject.getFileBasedRecommendations();
                    assert.strictEqual(recommendations.length, 2);
                    assert.ok(recommendations.some((extensionId) => extensionId === 'ms-dotnettools.csharp')); // stored recommendation that exists in product.extensionTips
                    assert.ok(recommendations.some((extensionId) => extensionId === 'ms-python.python')); // stored recommendation that exists in product.extensionImportantTips
                    assert.ok(
                        recommendations.every(
                            (extensionId) => extensionId !== 'ms-vscode.vscode-typescript-tslint-plugin'
                        )
                    ); // stored recommendation that is no longer in neither product.extensionTips nor product.extensionImportantTips
                });
            });
        }));

    test('ExtensionRecommendationsService: Get file based recommendations from storage (new format)', async () => {
        const milliSecondsInADay = 1000 * 60 * 60 * 24;
        const now = Date.now();
        const tenDaysOld = 10 * milliSecondsInADay;
        const storedRecommendations = `{"ms-dotnettools.csharp": ${now}, "ms-python.python": ${now}, "ms-vscode.vscode-typescript-tslint-plugin": ${now}, "lukehoban.Go": ${tenDaysOld}}`;
        instantiationService
            .get(IStorageService)
            .store(
                'extensionsAssistant/recommendations',
                storedRecommendations,
                StorageScope.PROFILE,
                StorageTarget.MACHINE
            );

        await setUpFolderWorkspace('myFolder', []);
        testObject = disposableStore.add(instantiationService.createInstance(ExtensionRecommendationsService));
        await testObject.activationPromise;

        const recommendations = testObject.getFileBasedRecommendations();
        assert.strictEqual(recommendations.length, 2);
        assert.ok(recommendations.some((extensionId) => extensionId === 'ms-dotnettools.csharp')); // stored recommendation that exists in product.extensionTips
        assert.ok(recommendations.some((extensionId) => extensionId === 'ms-python.python')); // stored recommendation that exists in product.extensionImportantTips
        assert.ok(recommendations.every((extensionId) => extensionId !== 'ms-vscode.vscode-typescript-tslint-plugin')); // stored recommendation that is no longer in neither product.extensionTips nor product.extensionImportantTips
        assert.ok(recommendations.every((extensionId) => extensionId !== 'lukehoban.Go')); //stored recommendation that is older than a week
    });
});
