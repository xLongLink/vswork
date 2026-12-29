/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Schemas } from '@vswork/core/common/network.js';
import { IPager } from '@vswork/core/common/paging.js';
import { platform } from '@vswork/core/common/platform.js';
import { arch } from '@vswork/core/common/process.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/virtualScheduling/index.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import {
    ExtensionGalleryManifestStatus,
    IExtensionGalleryManifestService
} from '@vswork/platform/extensionManagement/common/extensionGalleryManifest.js';
import { ExtensionGalleryService } from '@vswork/platform/extensionManagement/common/extensionGalleryService.js';
import {
    getTargetPlatform,
    IExtensionGalleryService,
    IExtensionManagementService,
    IGalleryExtension,
    IQueryOptions,
    MarketplaceDeprecationConfigKey,
    SortBy
} from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ExtensionType, IExtension } from '@vswork/platform/extensions/common/extensions.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { IListService, ListService, WorkbenchPagedList } from '@vswork/platform/list/browser/listService.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { IMeteredConnectionService } from '@vswork/platform/meteredConnection/common/meteredConnection.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IUpdateService, State } from '@vswork/platform/update/common/update.js';
import { IURLService } from '@vswork/platform/url/common/url.js';
import { NativeURLService } from '@vswork/platform/url/common/urlService.js';
import { toUserDataProfile } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IViewDescriptorService, ViewContainerLocation } from '../../../../src/common/views.js';
import { ExtensionsListView } from '../../../../src/contrib/extensions/browser/extensionsViews.js';
import {
    Extension,
    ExtensionsWorkbenchService
} from '../../../../src/contrib/extensions/browser/extensionsWorkbenchService.js';
import {
    IExtension as IWorkbenchExtension,
    IExtensionsWorkbenchService
} from '../../../../src/contrib/extensions/common/extensions.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import {
    EnablementState,
    IExtensionManagementServer,
    IExtensionManagementServerService,
    IProfileAwareExtensionManagementService,
    IWorkbenchExtensionEnablementService,
    IWorkbenchExtensionManagementService
} from '../../../../src/services/extensionManagement/common/extensionManagement.js';
import {
    ExtensionRecommendationReason,
    IExtensionRecommendationsService
} from '../../../../src/services/extensionRecommendations/common/extensionRecommendations.js';
import { IExtensionService, toExtensionDescription } from '../../../../src/services/extensions/common/extensions.js';
import { IRemoteAgentService } from '../../../../src/services/remote/common/remoteAgentService.js';
import { RemoteAgentService } from '../../../../src/services/remote/electron-browser/remoteAgentService.js';
import { IUserDataProfileService } from '../../../../src/services/userDataProfile/common/userDataProfile.js';
import { UserDataProfileService } from '../../../../src/services/userDataProfile/common/userDataProfileService.js';
import { TestMenuService } from '../../../browser/workbenchTestServices.js';
import { TestContextService } from '../../../common/workbenchTestServices.js';
import { TestSharedProcessService } from '../../../electron-browser/workbenchTestServices.js';
import { TestExtensionEnablementService } from '../../../services/extensionManagement/browser/extensionEnablementService.test.js';
import { aGalleryExtension, aLocalExtension } from './extensionFixtures.js';

suite('ExtensionsViews Tests', () => {
    const disposableStore = ensureNoDisposablesAreLeakedInTestSuite();

    let instantiationService: TestInstantiationService;
    let testableView: ExtensionsListView;

    const localEnabledTheme = aLocalExtension(
        'first-enabled-extension',
        { categories: ['Themes', 'random'] },
        { installedTimestamp: 123456 }
    );
    const localEnabledLanguage = aLocalExtension(
        'second-enabled-extension',
        { categories: ['Programming languages'], version: '1.0.0' },
        { installedTimestamp: Date.now(), updated: false }
    );
    const localDisabledTheme = aLocalExtension(
        'first-disabled-extension',
        { categories: ['themes'] },
        { installedTimestamp: 234567 }
    );
    const localDisabledLanguage = aLocalExtension(
        'second-disabled-extension',
        { categories: ['programming languages'] },
        { installedTimestamp: Date.now() - 50000, updated: true }
    );
    const localRandom = aLocalExtension(
        'random-enabled-extension',
        { categories: ['random'] },
        { installedTimestamp: 345678 }
    );
    const builtInTheme = aLocalExtension(
        'my-theme',
        { categories: ['Themes'], contributes: { themes: [{ label: 'my-theme' }] } },
        { type: ExtensionType.System, installedTimestamp: 222 }
    );
    const builtInBasic = aLocalExtension(
        'my-lang',
        { categories: ['Programming Languages'], contributes: { grammars: [{ language: 'my-language' }] } },
        { type: ExtensionType.System, installedTimestamp: 666666 }
    );

    let queryPage = aPage([]);
    const galleryExtensions: IGalleryExtension[] = [];

    const workspaceRecommendationA = aGalleryExtension('workspace-recommendation-A');
    const workspaceRecommendationB = aGalleryExtension('workspace-recommendation-B');
    const configBasedRecommendationA = aGalleryExtension('configbased-recommendation-A');
    const configBasedRecommendationB = aGalleryExtension('configbased-recommendation-B');
    const fileBasedRecommendationA = aGalleryExtension('filebased-recommendation-A');
    const fileBasedRecommendationB = aGalleryExtension('filebased-recommendation-B');
    const otherRecommendationA = aGalleryExtension('other-recommendation-A');

    setup(async () => {
        instantiationService = disposableStore.add(new TestInstantiationService());
        instantiationService.stub(ITelemetryService, NullTelemetryService);
        instantiationService.stub(ILogService, NullLogService);
        instantiationService.stub(IFileService, disposableStore.add(new FileService(new NullLogService())));
        instantiationService.stub(IProductService, {});
        instantiationService.stub(IEditorService, { editors: [] });

        instantiationService.stub(IWorkspaceContextService, new TestContextService());
        instantiationService.stub(IConfigurationService, new TestConfigurationService());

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
            getInstalledWorkspaceExtensions() {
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
            },
            updateMetadata(local) {
                return Promise.resolve(local);
            }
        });
        instantiationService.stub(IRemoteAgentService, RemoteAgentService);
        instantiationService.stub(IContextKeyService, new MockContextKeyService());
        instantiationService.stub(IMenuService, new TestMenuService());

        const localExtensionManagementServer = {
            extensionManagementService: instantiationService.get(
                IExtensionManagementService
            ) as IProfileAwareExtensionManagementService,
            label: 'local',
            id: 'vscode-local'
        };
        instantiationService.stub(IExtensionManagementServerService, {
            get localExtensionManagementServer(): IExtensionManagementServer {
                return localExtensionManagementServer;
            },
            getExtensionManagementServer(extension: IExtension): IExtensionManagementServer | null {
                if (extension.location.scheme === Schemas.file) {
                    return localExtensionManagementServer;
                }
                throw new Error(`Invalid Extension ${extension.location.toString()}`);
            }
        });

        instantiationService.stub(
            IWorkbenchExtensionEnablementService,
            disposableStore.add(new TestExtensionEnablementService(instantiationService))
        );
        instantiationService.stub(
            IUserDataProfileService,
            disposableStore.add(
                new UserDataProfileService(toUserDataProfile('test', 'test', URI.file('foo'), URI.file('cache')))
            )
        );

        const reasons: Record<string, { reasonId: ExtensionRecommendationReason; reasonText: string }> = {};
        reasons[workspaceRecommendationA.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.Workspace
        };
        reasons[workspaceRecommendationB.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.Workspace
        };
        reasons[fileBasedRecommendationA.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.File
        };
        reasons[fileBasedRecommendationB.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.File
        };
        reasons[otherRecommendationA.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.Executable
        };
        reasons[configBasedRecommendationA.identifier.id] = {
            reasonText: '',
            reasonId: ExtensionRecommendationReason.WorkspaceConfig
        };
        instantiationService.stub(IExtensionRecommendationsService, {
            getWorkspaceRecommendations() {
                return Promise.resolve([
                    workspaceRecommendationA.identifier.id,
                    workspaceRecommendationB.identifier.id
                ]);
            },
            getConfigBasedRecommendations() {
                return Promise.resolve({
                    important: [configBasedRecommendationA.identifier.id],
                    others: [configBasedRecommendationB.identifier.id]
                });
            },
            getImportantRecommendations(): Promise<string[]> {
                return Promise.resolve([]);
            },
            getFileBasedRecommendations() {
                return [fileBasedRecommendationA.identifier.id, fileBasedRecommendationB.identifier.id];
            },
            getOtherRecommendations() {
                return Promise.resolve([configBasedRecommendationB.identifier.id, otherRecommendationA.identifier.id]);
            },
            getAllRecommendationsWithReason() {
                return reasons;
            }
        });
        instantiationService.stub(IURLService, NativeURLService);

        instantiationService.stubPromise(IExtensionManagementService, 'getInstalled', [
            localEnabledTheme,
            localEnabledLanguage,
            localRandom,
            localDisabledTheme,
            localDisabledLanguage,
            builtInTheme,
            builtInBasic
        ]);
        instantiationService.stubPromise(
            IExtensionManagementService,
            'getExtensgetExtensionsControlManifestionsReport',
            {}
        );

        instantiationService.stub(IExtensionGalleryService, <Partial<IExtensionGalleryService>>{
            query: () => {
                return Promise.resolve(queryPage);
            },
            getCompatibleExtension: (gallery) => {
                return Promise.resolve(gallery);
            },
            getExtensions: (infos) =>
                asPromise(() => {
                    const result: IGalleryExtension[] = [];
                    for (const info of infos) {
                        const extension = galleryExtensions.find((e) => e.identifier.id === info.id);
                        if (extension) {
                            result.push(extension);
                        }
                    }
                    return result;
                }),
            isEnabled: () => true,
            isExtensionCompatible: () => Promise.resolve(true)
        });

        instantiationService.stub(IViewDescriptorService, {
            getViewLocationById(): ViewContainerLocation {
                return ViewContainerLocation.Sidebar;
            },
            onDidChangeLocation: Event.None
        });

        instantiationService.stub(IExtensionService, {
            onDidChangeExtensions: Event.None,
            extensions: [
                toExtensionDescription(localEnabledTheme),
                toExtensionDescription(localEnabledLanguage),
                toExtensionDescription(localRandom),
                toExtensionDescription(builtInTheme),
                toExtensionDescription(builtInBasic)
            ],
            canAddExtension: (_extension) => true,
            whenInstalledExtensionsRegistered: () => Promise.resolve(true)
        });
        await (<TestExtensionEnablementService>(
            instantiationService.get(IWorkbenchExtensionEnablementService)
        )).setEnablement([localDisabledTheme], EnablementState.DisabledGlobally);
        await (<TestExtensionEnablementService>(
            instantiationService.get(IWorkbenchExtensionEnablementService)
        )).setEnablement([localDisabledLanguage], EnablementState.DisabledGlobally);

        instantiationService.stub(IUpdateService, { onStateChange: Event.None, state: State.Uninitialized });
        instantiationService.stub(IMeteredConnectionService, {
            isConnectionMetered: false,
            onDidChangeIsConnectionMetered: Event.None
        });
        instantiationService.set(
            IExtensionsWorkbenchService,
            disposableStore.add(instantiationService.createInstance(ExtensionsWorkbenchService))
        );
        testableView = disposableStore.add(
            instantiationService.createInstance(ExtensionsListView, {}, { id: '', title: '' })
        );
        queryPage = aPage([]);

        galleryExtensions.splice(
            0,
            galleryExtensions.length,
            ...[
                workspaceRecommendationA,
                workspaceRecommendationB,
                configBasedRecommendationA,
                configBasedRecommendationB,
                fileBasedRecommendationA,
                fileBasedRecommendationB,
                otherRecommendationA
            ]
        );
    });

    test('Test query types', () => {
        assert.strictEqual(ExtensionsListView.isBuiltInExtensionsQuery('@builtin'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@installed'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@enabled'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@disabled'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@outdated'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@updates'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@sort:name'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@sort:updateDate'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@installed searchText'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@enabled searchText'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@disabled searchText'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@outdated searchText'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@updates searchText'), true);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@agentPlugins @installed'), false);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@agentPlugins @installed searchText'), false);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@mcp @installed'), false);
        assert.strictEqual(ExtensionsListView.isLocalExtensionsQuery('@mcp @installed searchText'), false);
    });

    async function galleryQueryFor(search: string): Promise<IQueryOptions> {
        const queries: IQueryOptions[] = [];
        instantiationService.stub(IExtensionGalleryService, 'query', (options: IQueryOptions) => {
            queries.push(options);
            return Promise.resolve(aPage());
        });
        await testableView.show(search);
        assert.strictEqual(queries.length, 1);
        return queries[0];
    }

    test('Test empty query equates to sort by install count', async () => {
        const options = await galleryQueryFor('');
        assert.strictEqual(options.sortBy, SortBy.InstallCount);
    });

    test('Test non empty query without sort doesnt use sortBy', async () => {
        const options = await galleryQueryFor('some extension');
        assert.strictEqual(options.sortBy, undefined);
    });

    test('Test query with sort uses sortBy', async () => {
        const options = await galleryQueryFor('some extension @sort:rating');
        assert.strictEqual(options.sortBy, SortBy.WeightedRating);
    });

    test('Test default view actions required sorting', async () => {
        queryPage = aPage([
            aGalleryExtension(localEnabledLanguage.manifest.name, {
                publisher: localEnabledLanguage.manifest.publisher,
                version: '1.0.1',
                identifier: localDisabledLanguage.identifier
            })
        ]);

        const workbenchService = instantiationService.get(IExtensionsWorkbenchService);
        const extension = (await workbenchService.queryLocal()).find(
            (ex) => ex.identifier.id === localEnabledLanguage.identifier.id
        );

        await new Promise<void>((c) => {
            const disposable = workbenchService.onChange(() => {
                if (extension?.outdated) {
                    disposable.dispose();
                    c();
                }
            });
            Promise.resolve(
                instantiationService.get(IExtensionsWorkbenchService).queryGallery(CancellationToken.None)
            ).catch(onUnexpectedError);
        });

        const result = await testableView.show('@installed');
        assert.strictEqual(result.length, 5, 'Unexpected number of results for @installed query');
        const actual = [
            result.get(0).name,
            result.get(1).name,
            result.get(2).name,
            result.get(3).name,
            result.get(4).name
        ];
        const expected = [
            localEnabledLanguage.manifest.name,
            localEnabledTheme.manifest.name,
            localRandom.manifest.name,
            localDisabledTheme.manifest.name,
            localDisabledLanguage.manifest.name
        ];
        for (let i = 0; i < result.length; i++) {
            assert.strictEqual(
                actual[i],
                expected[i],
                'Unexpected extension for @installed query with outadted extension.'
            );
        }
    });

    test('Test installed query results', async () => {
        await testableView.show('@installed').then((result) => {
            assert.strictEqual(result.length, 5, 'Unexpected number of results for @installed query');
            const actual = [
                result.get(0).name,
                result.get(1).name,
                result.get(2).name,
                result.get(3).name,
                result.get(4).name
            ].sort();
            const expected = [
                localDisabledTheme.manifest.name,
                localEnabledTheme.manifest.name,
                localRandom.manifest.name,
                localDisabledLanguage.manifest.name,
                localEnabledLanguage.manifest.name
            ];
            for (let i = 0; i < result.length; i++) {
                assert.strictEqual(actual[i], expected[i], 'Unexpected extension for @installed query.');
            }
        });

        await testableView.show('@installed first').then((result) => {
            assert.strictEqual(result.length, 2, 'Unexpected number of results for @installed query');
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @installed query with search text.'
            );
            assert.strictEqual(
                result.get(1).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @installed query with search text.'
            );
        });

        await testableView.show('@disabled').then((result) => {
            assert.strictEqual(result.length, 2, 'Unexpected number of results for @disabled query');
            assert.strictEqual(
                result.get(0).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @disabled query.'
            );
            assert.strictEqual(
                result.get(1).name,
                localDisabledLanguage.manifest.name,
                'Unexpected extension for @disabled query.'
            );
        });

        await testableView.show('@enabled').then((result) => {
            assert.strictEqual(result.length, 3, 'Unexpected number of results for @enabled query');
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @enabled query.'
            );
            assert.strictEqual(
                result.get(1).name,
                localRandom.manifest.name,
                'Unexpected extension for @enabled query.'
            );
            assert.strictEqual(
                result.get(2).name,
                localEnabledLanguage.manifest.name,
                'Unexpected extension for @enabled query.'
            );
        });

        await testableView.show('@builtin category:themes').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @builtin category:themes query');
            assert.strictEqual(
                result.get(0).name,
                builtInTheme.manifest.name,
                'Unexpected extension for @builtin:themes query.'
            );
        });

        await testableView.show('@builtin category:"programming languages"').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @builtin:basics query');
            assert.strictEqual(
                result.get(0).name,
                builtInBasic.manifest.name,
                'Unexpected extension for @builtin:basics query.'
            );
        });

        await testableView.show('@builtin').then((result) => {
            assert.strictEqual(result.length, 2, 'Unexpected number of results for @builtin query');
            assert.strictEqual(
                result.get(0).name,
                builtInBasic.manifest.name,
                'Unexpected extension for @builtin query.'
            );
            assert.strictEqual(
                result.get(1).name,
                builtInTheme.manifest.name,
                'Unexpected extension for @builtin query.'
            );
        });

        await testableView.show('@builtin my-theme').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @builtin query');
            assert.strictEqual(
                result.get(0).name,
                builtInTheme.manifest.name,
                'Unexpected extension for @builtin query.'
            );
        });
    });

    test('deprecated query filters effective API and fallback metadata with text and sort', async () => {
        const configuration = instantiationService.get(IConfigurationService) as TestConfigurationService;
        await configuration.setUserConfiguration(MarketplaceDeprecationConfigKey, true);
        const workbenchService = instantiationService.get(IExtensionsWorkbenchService);
        await workbenchService.queryLocal();
        const first = workbenchService.local.find((e) => e.name === localEnabledTheme.manifest.name) as Extension;
        const second = workbenchService.local.find((e) => e.name === localDisabledTheme.manifest.name) as Extension;
        first.setMarketplaceDeprecationInfo({ source: 'marketplace' });
        instantiationService.stubPromise(IWorkbenchExtensionManagementService, 'getExtensionsControlManifest', {
            malicious: [],
            search: [],
            deprecated: { [second.identifier.id.toLowerCase()]: {} }
        });

        const model = await testableView.show('@deprecated first @sort:name');
        assert.deepStrictEqual(
            Array.from({ length: model.length }, (_, i) => model.get(i).name),
            [second.name, first.name]
        );
    });

    test('deprecated query retains focus and selection when metadata changes without changing entries', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const configuration = instantiationService.get(IConfigurationService) as TestConfigurationService;
            await configuration.setUserConfiguration(MarketplaceDeprecationConfigKey, true);
            const workbenchService = instantiationService.get(IExtensionsWorkbenchService);
            await workbenchService.queryLocal();
            const extension = workbenchService.local.find(
                (e) => e.name === localEnabledTheme.manifest.name
            ) as Extension;
            extension.setMarketplaceDeprecationInfo({ source: 'marketplace', additionalInfo: 'First advice' });
            instantiationService.stub(IListService, disposableStore.add(new ListService()));
            const list = disposableStore.add(
                instantiationService.createInstance(
                    WorkbenchPagedList<IWorkbenchExtension>,
                    'deprecated',
                    document.createElement('div'),
                    { getHeight: () => 20, getTemplateId: () => 'extension' },
                    [
                        {
                            templateId: 'extension',
                            renderTemplate: (container) => container,
                            renderElement: (extension, _index, container: HTMLElement) => {
                                container.textContent = extension.displayName;
                            },
                            renderPlaceholder: (_index, container: HTMLElement) => {
                                container.textContent = '';
                            },
                            disposeTemplate: () => {}
                        }
                    ],
                    {}
                )
            );
            testableView['list'] = list;
            await testableView.show('@deprecated');
            const model = list.model;
            list.setFocus([0]);
            list.setSelection([0]);

            queryPage = aPage([
                aGalleryExtension(extension.name, {
                    deprecationInfo: { source: 'marketplace', additionalInfo: 'Updated advice' }
                })
            ]);
            await workbenchService.queryGallery(CancellationToken.None);
            await timeout(200);
            assert.deepStrictEqual(
                {
                    retainedModel: list.model === model,
                    message: model.get(0).deprecationInfo?.additionalInfo,
                    focus: list.getFocus(),
                    selection: list.getSelection()
                },
                { retainedModel: true, message: 'Updated advice', focus: [0], selection: [0] }
            );
        }));

    test('deprecated query refreshes an empty result, applies switch changes immediately, and handles API removal', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const configuration = instantiationService.get(IConfigurationService) as TestConfigurationService;
            await configuration.setUserConfiguration(MarketplaceDeprecationConfigKey, true);
            const workbenchService = instantiationService.get(IExtensionsWorkbenchService);
            await testableView.show('@deprecated');
            const counts = [testableView.count()];

            queryPage = aPage([
                aGalleryExtension(localEnabledTheme.manifest.name, { deprecationInfo: { source: 'marketplace' } })
            ]);
            await workbenchService.queryGallery(CancellationToken.None);
            await timeout(200);
            counts.push(testableView.count());

            for (const enabled of [false, true]) {
                await configuration.setUserConfiguration(MarketplaceDeprecationConfigKey, enabled);
                configuration.onDidChangeConfigurationEmitter.fire({
                    source: ConfigurationTarget.USER,
                    affectedKeys: new Set([MarketplaceDeprecationConfigKey]),
                    change: { keys: [MarketplaceDeprecationConfigKey], overrides: [] },
                    affectsConfiguration: (key) => key === MarketplaceDeprecationConfigKey
                });
                await timeout(200);
                counts.push(testableView.count());
                await workbenchService.queryGallery(CancellationToken.None);
                await timeout(200);
                counts.push(testableView.count());
            }

            queryPage = aPage([aGalleryExtension(localEnabledTheme.manifest.name)]);
            await workbenchService.queryGallery(CancellationToken.None);
            await timeout(200);
            counts.push(testableView.count());
            assert.deepStrictEqual(counts, [0, 1, 0, 0, 1, 1, 0]);
        }));

    test('Test installed query with category', async () => {
        await testableView.show('@installed category:themes').then((result) => {
            assert.strictEqual(result.length, 2, 'Unexpected number of results for @installed query with category');
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @installed query with category.'
            );
            assert.strictEqual(
                result.get(1).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @installed query with category.'
            );
        });

        await testableView.show('@installed category:"themes"').then((result) => {
            assert.strictEqual(
                result.length,
                2,
                'Unexpected number of results for @installed query with quoted category'
            );
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @installed query with quoted category.'
            );
            assert.strictEqual(
                result.get(1).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @installed query with quoted category.'
            );
        });

        await testableView.show('@installed category:"programming languages"').then((result) => {
            assert.strictEqual(
                result.length,
                2,
                'Unexpected number of results for @installed query with quoted category including space'
            );
            assert.strictEqual(
                result.get(0).name,
                localEnabledLanguage.manifest.name,
                'Unexpected extension for @installed query with quoted category including space.'
            );
            assert.strictEqual(
                result.get(1).name,
                localDisabledLanguage.manifest.name,
                'Unexpected extension for @installed query with quoted category inlcuding space.'
            );
        });

        await testableView.show('@installed category:themes category:random').then((result) => {
            assert.strictEqual(
                result.length,
                3,
                'Unexpected number of results for @installed query with multiple category'
            );
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @installed query with multiple category.'
            );
            assert.strictEqual(
                result.get(1).name,
                localRandom.manifest.name,
                'Unexpected extension for @installed query with multiple category.'
            );
            assert.strictEqual(
                result.get(2).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @installed query with multiple category.'
            );
        });

        await testableView.show('@enabled category:themes').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @enabled query with category');
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @enabled query with category.'
            );
        });

        await testableView.show('@enabled category:"themes"').then((result) => {
            assert.strictEqual(
                result.length,
                1,
                'Unexpected number of results for @enabled query with quoted category'
            );
            assert.strictEqual(
                result.get(0).name,
                localEnabledTheme.manifest.name,
                'Unexpected extension for @enabled query with quoted category.'
            );
        });

        await testableView.show('@enabled category:"programming languages"').then((result) => {
            assert.strictEqual(
                result.length,
                1,
                'Unexpected number of results for @enabled query with quoted category inlcuding space'
            );
            assert.strictEqual(
                result.get(0).name,
                localEnabledLanguage.manifest.name,
                'Unexpected extension for @enabled query with quoted category including space.'
            );
        });

        await testableView.show('@disabled category:themes').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @disabled query with category');
            assert.strictEqual(
                result.get(0).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @disabled query with category.'
            );
        });

        await testableView.show('@disabled category:"themes"').then((result) => {
            assert.strictEqual(
                result.length,
                1,
                'Unexpected number of results for @disabled query with quoted category'
            );
            assert.strictEqual(
                result.get(0).name,
                localDisabledTheme.manifest.name,
                'Unexpected extension for @disabled query with quoted category.'
            );
        });

        await testableView.show('@disabled category:"programming languages"').then((result) => {
            assert.strictEqual(
                result.length,
                1,
                'Unexpected number of results for @disabled query with quoted category inlcuding space'
            );
            assert.strictEqual(
                result.get(0).name,
                localDisabledLanguage.manifest.name,
                'Unexpected extension for @disabled query with quoted category including space.'
            );
        });
    });

    test('Test local query with sorting order', async () => {
        await testableView.show('@recentlyUpdated').then((result) => {
            assert.strictEqual(result.length, 1, 'Unexpected number of results for @recentlyUpdated');
            assert.strictEqual(
                result.get(0).name,
                localDisabledLanguage.manifest.name,
                'Unexpected default sort order of extensions for @recentlyUpdate query'
            );
        });

        await testableView.show('@installed @sort:updateDate').then((result) => {
            assert.strictEqual(
                result.length,
                5,
                'Unexpected number of results for @sort:updateDate. Expected all localy installed Extension which are not builtin'
            );
            const actual = [
                result.get(0).local?.installedTimestamp,
                result.get(1).local?.installedTimestamp,
                result.get(2).local?.installedTimestamp,
                result.get(3).local?.installedTimestamp,
                result.get(4).local?.installedTimestamp
            ];
            const expected = [
                localEnabledLanguage.installedTimestamp,
                localDisabledLanguage.installedTimestamp,
                localRandom.installedTimestamp,
                localDisabledTheme.installedTimestamp,
                localEnabledTheme.installedTimestamp
            ];
            for (let i = 0; i < result.length; i++) {
                assert.strictEqual(actual[i], expected[i], 'Unexpected extension sorting for @sort:updateDate query.');
            }
        });
    });

    test('Test @recommended:workspace query', () => {
        const workspaceRecommendedExtensions = [
            workspaceRecommendationA,
            workspaceRecommendationB,
            configBasedRecommendationA
        ];

        return testableView.show('@recommended:workspace').then((result) => {
            assert.strictEqual(result.length, workspaceRecommendedExtensions.length);
            for (let i = 0; i < workspaceRecommendedExtensions.length; i++) {
                assert.strictEqual(result.get(i).identifier.id, workspaceRecommendedExtensions[i].identifier.id);
            }
        });
    });

    test('Test @recommended query', async () => {
        const allRecommendedExtensions = [
            fileBasedRecommendationA,
            fileBasedRecommendationB,
            configBasedRecommendationB,
            otherRecommendationA
        ];

        const result = await testableView.show('@recommended');
        assert.strictEqual(result.length, allRecommendedExtensions.length);
        for (let i = 0; i < allRecommendedExtensions.length; i++) {
            assert.strictEqual(result.get(i).identifier.id, allRecommendedExtensions[i].identifier.id);
        }
    });

    test('Test @recommended:all query', async () => {
        const allRecommendedExtensions = [
            workspaceRecommendationA,
            workspaceRecommendationB,
            configBasedRecommendationA,
            fileBasedRecommendationA,
            fileBasedRecommendationB,
            configBasedRecommendationB,
            otherRecommendationA
        ];

        const result = await testableView.show('@recommended:all');
        assert.strictEqual(result.length, allRecommendedExtensions.length);
        for (let i = 0; i < allRecommendedExtensions.length; i++) {
            assert.strictEqual(result.get(i).identifier.id, allRecommendedExtensions[i].identifier.id);
        }
    });

    test('Test search', async () => {
        const results = [
            fileBasedRecommendationA,
            workspaceRecommendationA,
            otherRecommendationA,
            workspaceRecommendationB
        ];
        queryPage = aPage(results);
        const result = await testableView.show('search-me');
        assert.strictEqual(result.length, results.length);
        for (let i = 0; i < results.length; i++) {
            assert.strictEqual(result.get(i).identifier.id, results[i].identifier.id);
        }
    });

    test('Test preferred search experiment', async () => {
        queryPage = aPage(
            [fileBasedRecommendationA, workspaceRecommendationA, otherRecommendationA, workspaceRecommendationB],
            5
        );
        const notInFirstPage = aGalleryExtension('not-in-first-page');
        galleryExtensions.push(notInFirstPage);
        const expected = [
            workspaceRecommendationA,
            notInFirstPage,
            workspaceRecommendationB,
            fileBasedRecommendationA,
            otherRecommendationA
        ];

        instantiationService.stubPromise(IWorkbenchExtensionManagementService, 'getExtensionsControlManifest', {
            malicious: [],
            deprecated: {},
            search: [
                {
                    query: 'search-me',
                    preferredResults: [
                        workspaceRecommendationA.identifier.id,
                        notInFirstPage.identifier.id,
                        workspaceRecommendationB.identifier.id
                    ]
                }
            ]
        });

        const testObject = disposableStore.add(
            instantiationService.createInstance(ExtensionsListView, {}, { id: '', title: '' })
        );
        const result = await testObject.show('search-me');
        assert.strictEqual(result.length, expected.length);
        for (let i = 0; i < expected.length; i++) {
            assert.strictEqual(result.get(i).identifier.id, expected[i].identifier.id);
        }
    });

    test('Skip preferred search experiment when user defines sort order', async () => {
        const realResults = [
            fileBasedRecommendationA,
            workspaceRecommendationA,
            otherRecommendationA,
            workspaceRecommendationB
        ];
        queryPage = aPage(realResults);

        const result = await testableView.show('search-me @sort:installs');
        assert.strictEqual(result.length, realResults.length);
        for (let i = 0; i < realResults.length; i++) {
            assert.strictEqual(result.get(i).identifier.id, realResults[i].identifier.id);
        }
    });

    function aPage(objects: IGalleryExtension[] = [], total?: number): IPager<IGalleryExtension> {
        return { firstPage: objects, total: total ?? objects.length, pageSize: objects.length, getPage: () => null! };
    }
});
