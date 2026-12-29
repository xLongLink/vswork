/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILanguageFeaturesService } from '@vswork/editor/common/services/languageFeatures.js';
import { LanguageFeaturesService } from '@vswork/editor/common/services/languageFeaturesService.js';
import { createTextModel } from '@vswork/editor/tests/common/testTextModel.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { MarkerService } from '@vswork/platform/markers/common/markerService.js';
import { ISecretStorageService } from '@vswork/platform/secrets/common/secrets.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IAgentHostCustomizationService } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { IChatWidgetService } from '../../../../src/contrib/chat/browser/chat.js';
import { ContributionEnablementState } from '../../../../src/contrib/chat/common/enablement.js';
import { McpLanguageFeatures } from '../../../../src/contrib/mcp/browser/mcpLanguageFeatures.js';
import { ExternalDiscoverySource } from '../../../../src/contrib/mcp/common/mcpConfiguration.js';
import { IMcpCopilotGlobalConfigurationService } from '../../../../src/contrib/mcp/common/mcpCopilotGlobalConfigurationService.js';
import { IMcpRegistry } from '../../../../src/contrib/mcp/common/mcpRegistryTypes.js';
import {
    IMcpServer,
    IMcpService,
    IMcpWorkbenchService,
    McpCollectionDefinition,
    McpConnectionState
} from '../../../../src/contrib/mcp/common/mcpTypes.js';
import { IConfigurationResolverService } from '../../../../src/services/configurationResolver/common/configurationResolver.js';

type AgentHostMcpServer = ReturnType<IAgentHostCustomizationService['getMcpServers']>[number];

suite('MCP Language Features', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const configUri = URI.file('/home/me/.copilot/mcp-config.json');

    function setup(options: {
        collections?: readonly McpCollectionDefinition[];
        servers?: readonly IMcpServer[];
        copilotGlobalResource?: URI;
        agentHostSession?: URI;
        agentHostServers?: readonly AgentHostMcpServer[];
    }) {
        const instantiationService = store.add(new TestInstantiationService());
        const languageFeaturesService = new LanguageFeaturesService();
        const markerService = store.add(new MarkerService());
        instantiationService.stub(ILanguageFeaturesService, languageFeaturesService);
        instantiationService.stub(IMarkerService, markerService);
        instantiationService.stub(IMcpRegistry, {
            collections: constObservable(options.collections ?? []),
            onDidChangeInputs: Event.None
        });
        instantiationService.stub(IMcpWorkbenchService, {});
        instantiationService.stub(IMcpService, { servers: constObservable(options.servers ?? []) });
        instantiationService.stub(IChatWidgetService, {
            lastFocusedWidget: options.agentHostSession
                ? {
                      viewModel: { sessionResource: options.agentHostSession, model: { title: 'Fix the build' } },
                      onDidChangeViewModel: Event.None
                  }
                : undefined,
            onDidChangeFocusedWidget: Event.None,
            onDidChangeFocusedSession: Event.None
        } as Partial<IChatWidgetService> as IChatWidgetService);
        instantiationService.stub(IAgentHostCustomizationService, {
            onDidChangeCustomizations: Event.None,
            getMcpServers: () => options.agentHostServers ?? []
        });
        instantiationService.stub(IConfigurationResolverService, { resolvableVariables: new Set(['workspaceFolder']) });
        instantiationService.stub(ISecretStorageService, {
            onDidChangeSecret: Event.None,
            get: () => Promise.resolve(undefined)
        });
        instantiationService.stub(IMcpCopilotGlobalConfigurationService, {
            getConfigurationResource: () => asPromise(() => options.copilotGlobalResource)
        });
        store.add(instantiationService.createInstance(McpLanguageFeatures));

        const model = store.add(
            createTextModel(
                JSON.stringify(
                    {
                        mcpServers: {
                            local: { command: 'node', env: { TOKEN: '${MY_TOKEN}' } },
                            remote: { url: 'https://example.com/mcp', oauthClientId: 'client' }
                        }
                    },
                    undefined,
                    '\t'
                ),
                null,
                undefined,
                configUri
            )
        );

        return {
            markerService,
            provide: async () => {
                const [provider] = languageFeaturesService.codeLensProvider.all(model);
                const list = await provider.provideCodeLenses(model, CancellationToken.None);
                list?.dispose?.();
                return list?.lenses.map((lens) => ({
                    line: lens.range.startLineNumber,
                    title: lens.command?.title,
                    tooltip: lens.command?.tooltip,
                    args: lens.command?.arguments
                }));
            }
        };
    }

    test('shows controls for servers discovered from the Copilot CLI configuration', async () => {
        const collection = {
            id: 'copilot.null',
            discoverySource: ExternalDiscoverySource.Copilot,
            presentation: { origin: configUri }
        } as Partial<McpCollectionDefinition> as McpCollectionDefinition;
        const server = new (class extends mock<IMcpServer>() {
            override readonly collection = collection;
            override readonly definition = { id: 'copilot.null.local', label: 'local' };
            override readonly enablement = constObservable(ContributionEnablementState.EnabledProfile);
            override readonly connectionState = constObservable<McpConnectionState>({
                state: McpConnectionState.Kind.Stopped
            });
            override readonly tools = constObservable([]);
            override readonly prompts = constObservable([]);
            override readDefinitions() {
                return constObservable({ server: undefined, collection: undefined });
            }
        })();
        const { provide, markerService } = setup({ collections: [collection], servers: [server] });

        assert.deepStrictEqual(
            { lenses: await provide(), markers: markerService.read({ resource: configUri }) },
            {
                lenses: [
                    {
                        line: 3,
                        title: '$(debug-start) Start',
                        tooltip: undefined,
                        args: ['copilot.null.local', { autoTrustChanges: true }]
                    },
                    { line: 3, title: 'More...', tooltip: undefined, args: ['copilot.null.local'] }
                ],
                markers: []
            }
        );
    });

    test('ignores other files with the same name', async () => {
        const { provide } = setup({ copilotGlobalResource: URI.file('/elsewhere/mcp-config.json') });
        assert.strictEqual(await provide(), undefined);
    });
});
