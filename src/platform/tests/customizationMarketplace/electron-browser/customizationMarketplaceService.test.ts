/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IConfigurationChangeEvent, IConfigurationService } from '../../../src/configuration/common/configuration.js';
import {
    CustomizationMarketplaceConfiguration,
    getVisibleCustomizationMarketplaceSources
} from '../../../src/customizationMarketplace/common/customizationMarketplaceSources.js';
import { NativeCustomizationMarketplaceService } from '../../../src/customizationMarketplace/electron-browser/customizationMarketplaceService.js';
import { IMcpGalleryManifestService, McpGalleryManifestStatus } from '../../../src/mcp/common/mcpGalleryManifest.js';
import {
    GalleryMcpServerStatus,
    IGalleryMcpServer,
    IMcpGalleryService,
    mcpGalleryServiceEnablementConfig,
    mcpGalleryServiceUrlConfig
} from '../../../src/mcp/common/mcpManagement.js';
import { IProductService } from '../../../src/product/common/productService.js';
import { TestConfigurationService } from '../../configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '../../instantiation/common/instantiationServiceMock.js';

suite('NativeCustomizationMarketplaceService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('queries configured and default MCP registries without a platform GitHub Feed', async () => {
        const configuration = new TestConfigurationService({
            [CustomizationMarketplaceConfiguration.MarketplaceEnabled]: true,
            [CustomizationMarketplaceConfiguration.AgentFinderPublicFeedEnabled]: true,
            [mcpGalleryServiceEnablementConfig]: true,
            [mcpGalleryServiceUrlConfig]: 'https://registry.test'
        });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const galleryUrls: string[] = [];
        const services = store.add(new TestInstantiationService());
        services.stub(IConfigurationService, configuration);
        services.stub(IProductService, { mcpGallery: { serviceUrl: 'https://api.mcp.github.com' } } as IProductService);
        services.stub(
            IMcpGalleryManifestService,
            new (class extends mock<IMcpGalleryManifestService>() {
                override readonly mcpGalleryManifestStatus = McpGalleryManifestStatus.Available;
                override readonly onDidChangeMcpGalleryManifestStatus = Event.None;
                override getMcpGalleryManifest() {
                    return Promise.resolve({ url: 'https://registry.test', version: 'v0.1', resources: [] });
                }
                override getDefaultMcpGalleryManifest() {
                    return Promise.resolve({ url: 'https://api.mcp.github.com', version: 'v0.1', resources: [] });
                }
            })()
        );
        services.stub(
            IMcpGalleryService,
            new (class extends mock<IMcpGalleryService>() {
                override queryPage(
                    _options: { readonly pageSize: number },
                    _token: CancellationToken,
                    manifest?: { readonly url: string }
                ) {
                    return asPromise(() => {
                        const registryUrl = manifest?.url ?? '';
                        galleryUrls.push(registryUrl);
                        const name = registryUrl === 'https://registry.test' ? 'custom' : 'default';
                        return {
                            items: [
                                {
                                    name,
                                    displayName: name,
                                    description: '',
                                    version: '1.0',
                                    isLatest: true,
                                    status: GalleryMcpServerStatus.Active,
                                    publisher: name,
                                    configuration: {}
                                } satisfies IGalleryMcpServer
                            ],
                            total: 1
                        };
                    });
                }
            })()
        );
        const service = services.createInstance(NativeCustomizationMarketplaceService);

        const first = await service.query({ pageSize: 3 }, CancellationToken.None);
        await configuration.setUserConfiguration(
            CustomizationMarketplaceConfiguration.AgentFinderPublicFeedEnabled,
            false
        );
        const second = await service.query({ pageSize: 3 }, CancellationToken.None);

        assert.deepStrictEqual(
            {
                sources: service.sources.map((source) => source.id),
                pages: [first, second].map((page) => page.items.map((item) => [item.sourceId, item.identifier])),
                galleryUrls
            },
            {
                sources: ['mcpGallery'],
                pages: [
                    [
                        ['mcpGallery', 'custom:custom'],
                        ['mcpGallery', 'default:default']
                    ],
                    [
                        ['mcpGallery', 'custom:custom'],
                        ['mcpGallery', 'default:default']
                    ]
                ],
                galleryUrls: [
                    'https://registry.test',
                    'https://api.mcp.github.com',
                    'https://registry.test',
                    'https://api.mcp.github.com'
                ]
            }
        );
    });

    test('Marketplace visibility gates MCP Gallery discovery and isolates failures', async () => {
        const configuration = new TestConfigurationService({
            [CustomizationMarketplaceConfiguration.MarketplaceEnabled]: false,
            [mcpGalleryServiceUrlConfig]: 'https://registry.test'
        });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const services = store.add(new TestInstantiationService());
        services.stub(IConfigurationService, configuration);
        services.stub(
            IMcpGalleryService,
            new (class extends mock<IMcpGalleryService>() {
                override queryPage(): Promise<never> {
                    return Promise.reject(new Error('MCP registry unavailable'));
                }
            })()
        );
        services.stub(
            IMcpGalleryManifestService,
            new (class extends mock<IMcpGalleryManifestService>() {
                override readonly mcpGalleryManifestStatus = McpGalleryManifestStatus.Available;
                override readonly onDidChangeMcpGalleryManifestStatus = Event.None;
                override getMcpGalleryManifest() {
                    return Promise.resolve({ url: 'https://registry.test', version: 'v0.1', resources: [] });
                }
                override getDefaultMcpGalleryManifest() {
                    return Promise.resolve(null);
                }
            })()
        );
        services.stub(IProductService, { mcpGallery: { serviceUrl: 'https://api.mcp.github.com' } } as IProductService);
        const service = services.createInstance(NativeCustomizationMarketplaceService);
        const invisible = getVisibleCustomizationMarketplaceSources(configuration, service.sources);
        await configuration.setUserConfiguration(CustomizationMarketplaceConfiguration.MarketplaceEnabled, true);
        const page = await service.query({}, CancellationToken.None);

        assert.deepStrictEqual(
            { invisible, page },
            {
                invisible: [],
                page: {
                    items: [],
                    total: undefined,
                    nextCursor: undefined,
                    sourceErrors: [{ sourceId: 'mcpGallery', message: 'MCP registry unavailable' }]
                }
            }
        );
    });

    test('advertises the MCP Gallery source only while it is available and enabled', async () => {
        const configuration = new TestConfigurationService({
            [CustomizationMarketplaceConfiguration.MarketplaceEnabled]: true,
            [mcpGalleryServiceEnablementConfig]: true
        });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const services = store.add(new TestInstantiationService());
        services.stub(IConfigurationService, configuration);
        services.stub(IProductService, { mcpGallery: { serviceUrl: 'https://api.mcp.github.com' } } as IProductService);
        let status = McpGalleryManifestStatus.Unavailable;
        const statusChanges = store.add(new Emitter<McpGalleryManifestStatus>());
        services.stub(
            IMcpGalleryManifestService,
            new (class extends mock<IMcpGalleryManifestService>() {
                override get mcpGalleryManifestStatus() {
                    return status;
                }
                override readonly onDidChangeMcpGalleryManifestStatus = statusChanges.event;
                override getMcpGalleryManifest() {
                    return Promise.resolve(null);
                }
            })()
        );
        const service = services.createInstance(NativeCustomizationMarketplaceService);
        const sourceChanges: string[][] = [];
        store.add(service.onDidChangeSources(() => sourceChanges.push(service.sources.map((source) => source.id))));
        status = McpGalleryManifestStatus.Available;
        statusChanges.fire(status);
        await configuration.setUserConfiguration(mcpGalleryServiceEnablementConfig, false);
        configuration.onDidChangeConfigurationEmitter.fire(
            new (class extends mock<IConfigurationChangeEvent>() {
                override affectsConfiguration(section: string): boolean {
                    return section === mcpGalleryServiceEnablementConfig;
                }
            })()
        );
        await configuration.setUserConfiguration(mcpGalleryServiceUrlConfig, 'https://registry.test');
        configuration.onDidChangeConfigurationEmitter.fire(
            new (class extends mock<IConfigurationChangeEvent>() {
                override affectsConfiguration(section: string): boolean {
                    return section === mcpGalleryServiceUrlConfig;
                }
            })()
        );
        status = McpGalleryManifestStatus.Unavailable;
        statusChanges.fire(status);

        assert.deepStrictEqual(
            {
                sources: service.sources.map((source) => source.id),
                allSources: service.allSources.map((source) => source.id),
                sourceChanges
            },
            { sources: [], allSources: ['mcpGallery'], sourceChanges: [['mcpGallery'], [], ['mcpGallery'], []] }
        );
    });
});
