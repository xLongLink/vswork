/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    CustomizationEnablementKind,
    McpServerStatus
} from '@vswork/platform/agentHost/common/state/protocol/state.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ICustomizationMarketplaceResource } from '@vswork/platform/customizationMarketplace/common/customizationMarketplaceService.js';
import { CustomizationMarketplaceConfiguration } from '@vswork/platform/customizationMarketplace/common/customizationMarketplaceSources.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { EditorInput } from '@vswork/workbench/common/editor/editorInput.js';
import { IAgentHostCustomizationService } from '@vswork/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { AICustomizationManagementEditor } from '@vswork/workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagementEditor.js';
import {
    ICopilotConnector,
    ICopilotConnectorsService
} from '@vswork/workbench/contrib/chat/browser/aiCustomization/copilotConnectorsService.js';
import {
    AICustomizationManagementSection,
    IAICustomizationWorkspaceService
} from '@vswork/workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import {
    ICustomizationHarnessService,
    IHarnessDescriptor
} from '@vswork/workbench/contrib/chat/common/customizationHarnessService.js';
import {
    createCustomizationMarketplaceInstallationSnapshot,
    ICustomizationMarketplaceInstallService,
    IRecordedCustomizationMarketplaceResource
} from '@vswork/workbench/contrib/chat/common/customizationMarketplaceInstallService.js';
import { ContributionEnablementState } from '@vswork/workbench/contrib/chat/common/enablement.js';
import { IMcpRegistry } from '@vswork/workbench/contrib/mcp/common/mcpRegistryTypes.js';
import { IMcpServer, IMcpService, IMcpWorkbenchService } from '@vswork/workbench/contrib/mcp/common/mcpTypes.js';
import { IAgentHostMcpServer } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';

import { CustomizationsPanelDataSource } from '../../../../src/contrib/customizationsPanel/browser/customizationsPanelDataSource.js';
import { getCustomizationsPanelRows } from '../../../../src/contrib/customizationsPanel/common/customizationsPanelModel.js';

suite('CustomizationsPanelDataSource', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createDataSource(
        options: {
            sessionType?: string;
            servers?: readonly IAgentHostMcpServer[];
            localServers?: readonly IMcpServer[];
            connectors?: Partial<ICopilotConnectorsService>;
            changed?: Event<void>;
            installations?: readonly IRecordedCustomizationMarketplaceResource[];
            customizations?: Partial<IAgentHostCustomizationService>;
            editorService?: Partial<IEditorService>;
            bindSession?: (session: URI) => void;
        } = {}
    ) {
        const services = store.add(new TestInstantiationService());
        const session = observableValue(
            'session',
            URI.from({ scheme: options.sessionType ?? 'agent-host-copilotcli', path: '/session' })
        );
        const errors: string[] = [];
        services.stub(ICustomizationHarnessService, {
            activeSessionResource: session,
            getActiveDescriptor: () => upcastPartial<IHarnessDescriptor>({ hiddenMcpServerCollectionIds: [] }),
            bindSession: (resource) => {
                options.bindSession?.(resource);
                return Disposable.None;
            }
        });
        services.stub(IAgentHostCustomizationService, {
            onDidChangeCustomizations: options.changed ?? Event.None,
            getMcpServers: () => options.servers ?? [],
            ...options.customizations
        });
        services.stub(IMcpService, {
            servers: observableValue('mcpServers', options.localServers ?? []),
            enablementModel: {
                readEnabled: () => ContributionEnablementState.EnabledProfile,
                readProfileEnabled: () => true,
                remove: () => assert.fail('Must not remove profile enablement'),
                setEnabled: () => assert.fail('Must not change profile enablement')
            }
        });
        services.stub(IMcpWorkbenchService, { onChange: Event.None, local: [] });
        services.stub(IMcpRegistry, { collections: observableValue('mcpCollections', []) });
        services.stub(ICustomizationMarketplaceInstallService, {
            installations: observableValue(
                'installations',
                createCustomizationMarketplaceInstallationSnapshot(options.installations ?? [])
            )
        });
        services.stub(IAICustomizationWorkspaceService, { activeProjectLabel: observableValue('project', 'Project') });
        services.stub(IEditorService, { ...options.editorService });
        services.stub(INotificationService, { error: (error: Error) => errors.push(error.message) });
        services.stub(ICopilotConnectorsService, {
            onDidChange: Event.None,
            onDidChangeAccount: Event.None,
            connectors: [],
            ...options.connectors
        });
        services.stub(
            IConfigurationService,
            new TestConfigurationService({ [CustomizationMarketplaceConfiguration.CopilotConnectorsEnabled]: true })
        );
        services.stub(ILogService, new NullLogService());
        const source = store.add(services.createInstance(CustomizationsPanelDataSource));
        return { source, session, errors };
    }

    test('keeps an empty Agent Host inventory empty without reading plugin or extension inventories', () => {
        const { source } = createDataSource({ sessionType: 'agent-host-claude' });
        assert.deepStrictEqual(source.input.get(), { sessionResource: 'agent-host-claude:/session', mcpServers: [] });
    });

    for (const sessionType of ['agent-host-copilotcli', 'agent-host-claude', 'agent-host-codex']) {
        test(`uses effective session state and the owning MCP session setter for ${sessionType}`, async () => {
            const calls: boolean[] = [];
            const { source } = createDataSource({
                sessionType,
                servers: [
                    upcastPartial<IAgentHostMcpServer>({
                        id: 'server',
                        name: 'Server',
                        enabled: false,
                        status: McpServerStatus.Stopped,
                        enablement: [
                            { kind: CustomizationEnablementKind.Session, enabled: false },
                            { kind: CustomizationEnablementKind.Global, enabled: true }
                        ],
                        setEnabled: (enabled) =>
                            asPromise(() => {
                                calls.push(enabled);
                            })
                    })
                ]
            });
            const row = getCustomizationsPanelRows(source.input.get())[0];
            await source.setEnabled(row, true);
            assert.deepStrictEqual(
                { enabled: row.enabled, title: row.toggleTitle, calls },
                { enabled: false, title: 'Turn On for This Session', calls: [true] }
            );
        });
    }

    test('waits for the host to confirm an enablement change before completing', async () => {
        let resolveEnablement!: () => void;
        const confirmation = new Promise<void>((resolve) => {
            resolveEnablement = resolve;
        });
        let confirmed = false;
        const { source, errors } = createDataSource({
            servers: [
                upcastPartial<IAgentHostMcpServer>({
                    id: 'server',
                    name: 'Server',
                    enabled: false,
                    status: McpServerStatus.Stopped,
                    setEnabled: async () => {
                        await confirmation;
                        confirmed = true;
                    }
                })
            ]
        });
        const row = getCustomizationsPanelRows(source.input.get())[0];

        const pending = source.setEnabled(row, true);
        await Promise.resolve();
        assert.deepStrictEqual({ confirmed, errors }, { confirmed: false, errors: [] });

        resolveEnablement();
        await pending;
        assert.deepStrictEqual({ confirmed, errors }, { confirmed: true, errors: [] });
    });

    test('reports a rejected enablement change without treating it as successful', async () => {
        const { source, errors } = createDataSource({
            servers: [
                upcastPartial<IAgentHostMcpServer>({
                    id: 'server',
                    name: 'Server',
                    enabled: false,
                    status: McpServerStatus.Stopped,
                    setEnabled: () => {
                        return Promise.reject(new Error('Rejected by host'));
                    }
                })
            ]
        });
        const row = getCustomizationsPanelRows(source.input.get())[0];

        await source.setEnabled(row, true);

        assert.deepStrictEqual(errors, ['Rejected by host']);
    });

    test('keeps plugin MCPs flat, explains blocked and pending state, and rejects stale toggles', async () => {
        const changed = store.add(new Emitter<void>());
        const calls: boolean[] = [];
        const servers = [
            upcastPartial<IAgentHostMcpServer>({
                id: 'server',
                name: 'Server',
                sourcePluginName: 'Security',
                pluginId: 'plugin',
                enabled: true,
                status: McpServerStatus.AuthRequired,
                setEnabled: (enabled) =>
                    asPromise(() => {
                        calls.push(enabled);
                    })
            })
        ];
        const { source, session, errors } = createDataSource({ servers, changed: changed.event });
        const snapshots: { enabled: boolean; reason: string | undefined; attention: string | undefined }[] = [];
        store.add(
            autorun((reader) => {
                const row = getCustomizationsPanelRows(source.input.read(reader))[0];
                snapshots.push({ enabled: row.enabled, reason: row.readOnlyReason, attention: row.attention });
            })
        );
        const initial = getCustomizationsPanelRows(source.input.get())[0];
        servers[0] = {
            ...servers[0],
            enabled: false,
            disabledReason: { source: 'plugin', plugin: { id: 'plugin', name: 'Security', uri: 'file:///security' } }
        };
        changed.fire();
        await source.setEnabled(initial, true);
        servers[0] = { ...servers[0], enabled: true, disabledReason: undefined, waitingForSessionStart: true };
        changed.fire();
        await source.setEnabled(initial, true);
        servers[0] = { ...servers[0], enabled: true, waitingForSessionStart: false };
        changed.fire();
        session.set(URI.parse('agent-host-copilotcli:/other'), undefined);
        await source.setEnabled(initial, false);
        assert.deepStrictEqual(
            { snapshots, calls, errors },
            {
                snapshots: [
                    { enabled: true, reason: undefined, attention: 'signIn' },
                    { enabled: false, reason: 'Disabled because the Security plugin is off', attention: undefined },
                    { enabled: false, reason: 'Available when the session starts', attention: undefined },
                    { enabled: true, reason: undefined, attention: 'signIn' },
                    { enabled: true, reason: undefined, attention: 'signIn' }
                ],
                calls: [],
                errors: [
                    'Disabled because the Security plugin is off',
                    'Available when the session starts',
                    'This MCP server is no longer available in the selected session.'
                ]
            }
        );
    });

    test('routes row actions to the owning session and reveals a Connector by its server id and Connector name', async () => {
        const calls: unknown[] = [];
        const pane = Object.create(AICustomizationManagementEditor.prototype) as AICustomizationManagementEditor;
        pane.revealInstalledCustomization = (target) =>
            asPromise(() => {
                calls.push(target);
            });
        pane.selectSectionById = (section) => {
            calls.push(section);
            return true;
        };
        const { source, errors } = createDataSource({
            servers: [
                upcastPartial<IAgentHostMcpServer>({
                    id: 'connector-mail',
                    name: 'connector-mail',
                    connectorName: 'mail',
                    enabled: true,
                    status: McpServerStatus.Error
                })
            ],
            connectors: { getConnectors: () => Promise.resolve([]) },
            customizations: {
                authenticateMcpServer: (session, id) =>
                    asPromise(() => {
                        calls.push(`signIn ${String(session)} ${id}`);
                        return true;
                    }),
                showMcpServerLog: (session, id) =>
                    asPromise(() => {
                        calls.push(`output ${String(session)} ${id}`);
                    })
            },
            editorService: {
                openEditor: ((input: EditorInput) =>
                    asPromise(() => {
                        store.add(input);
                        return pane;
                    })) as unknown as IEditorService['openEditor']
            },
            bindSession: (session) => calls.push(`bind ${String(session)}`)
        });
        const row = getCustomizationsPanelRows(source.input.get())[0];

        await source.signIn(row);
        await source.showOutput(row);
        await source.showDetails(row);
        await source.manage(row);

        assert.deepStrictEqual(
            { calls, errors },
            {
                calls: [
                    'signIn agent-host-copilotcli:/session connector-mail',
                    'output agent-host-copilotcli:/session connector-mail',
                    'bind agent-host-copilotcli:/session',
                    {
                        section: AICustomizationManagementSection.McpServers,
                        name: 'connector-mail',
                        mcpServerId: 'connector-mail',
                        mcpConnectorName: 'mail'
                    },
                    'bind agent-host-copilotcli:/session',
                    AICustomizationManagementSection.McpServers
                ],
                errors: []
            }
        );
    });

    test('does not list local MCP servers for a non-Agent Host session', () => {
        const { source } = createDataSource({
            sessionType: 'local',
            localServers: [upcastPartial<IMcpServer>({ definition: { id: 'local', label: 'Local' } })]
        });
        assert.deepStrictEqual(source.input.get(), { sessionResource: 'local:/session', mcpServers: [] });
    });

    test('updates connector artwork by catalog identity even for a server waiting for sign-in', () => {
        const changed = store.add(new Emitter<void>());
        const icon = URI.parse('https://example.org/work.png');
        const servers = [
            upcastPartial<IAgentHostMcpServer>({
                id: 'opaque-id',
                name: 'runtime-name',
                connectorName: 'workiqmcp',
                displayName: 'Work IQ',
                enabled: true,
                status: McpServerStatus.AuthRequired
            }),
            upcastPartial<IAgentHostMcpServer>({
                id: 'user-id',
                name: 'workiqmcp',
                enabled: true,
                status: McpServerStatus.Ready
            })
        ];
        const catalog: ICopilotConnector[] = [];
        let loads = 0;
        const { source } = createDataSource({
            servers,
            connectors: {
                connectors: catalog,
                onDidChange: changed.event,
                getConnectors: () =>
                    asPromise(() => {
                        loads++;
                        return catalog;
                    })
            }
        });
        const snapshots: (string | undefined)[][] = [];
        store.add(
            autorun((reader) =>
                snapshots.push(
                    source.input
                        .read(reader)
                        .mcpServers.map((server) => (URI.isUri(server.icon) ? server.icon.toString() : undefined))
                )
            )
        );
        catalog.push(upcastPartial<ICopilotConnector>({ name: 'workiqmcp', icon, connectionStatus: 'unknown' }));
        changed.fire();
        catalog.length = 0;
        changed.fire();
        assert.deepStrictEqual(
            { loads, snapshots },
            {
                loads: 1,
                snapshots: [
                    [undefined, undefined],
                    [icon.toString(), undefined],
                    [undefined, undefined]
                ]
            }
        );
    });

    test('names an installed server by its catalog name, and a connector by its connector name', () => {
        const servers = [
            upcastPartial<IAgentHostMcpServer>({
                id: 'figma',
                name: 'com.figma.mcp/mcp',
                enabled: true,
                status: McpServerStatus.Ready,
                source: 'user'
            }),
            upcastPartial<IAgentHostMcpServer>({
                id: 'work',
                name: 'workiqmcp',
                connectorName: 'workiqmcp',
                displayName: 'Work IQ',
                enabled: true,
                status: McpServerStatus.Ready
            }),
            upcastPartial<IAgentHostMcpServer>({
                id: 'playwright',
                name: 'microsoft/playwright-mcp',
                enabled: true,
                status: McpServerStatus.Ready,
                source: 'user'
            })
        ];
        const resource = (identifier: string, displayName: string) =>
            upcastPartial<ICustomizationMarketplaceResource>({ sourceId: 'catalog', identifier, displayName });
        const { source } = createDataSource({
            servers,
            connectors: { getConnectors: () => Promise.resolve([]) },
            installations: [
                {
                    resource: resource('figma', 'Figma MCP Server'),
                    state: { kind: 'installed', target: { kind: 'mcp', id: 'figma' } }
                },
                {
                    resource: resource('work', 'Work IQ catalog'),
                    state: { kind: 'installed', target: { kind: 'mcp', id: 'work' } }
                },
                {
                    resource: resource('microsoft/playwright-mcp', 'microsoft/playwright-mcp'),
                    state: { kind: 'installed', target: { kind: 'mcp', id: 'playwright' } },
                    uncatalogued: true
                }
            ]
        });
        assert.deepStrictEqual(
            source.input.get().mcpServers.map((server) => `${server.name} · ${server.source}`),
            ['Figma MCP Server · Marketplace', 'Work IQ (Connector) · Marketplace', 'microsoft/playwright-mcp · User']
        );
    });

    test('keeps a failed server failed while the runtime retries it', () => {
        const changed = store.add(new Emitter<void>());
        const servers = [
            upcastPartial<IAgentHostMcpServer>({
                id: 'work',
                name: 'work',
                enabled: true,
                status: McpServerStatus.Error
            })
        ];
        const { source } = createDataSource({ servers, changed: changed.event });
        const states: string[] = [];
        store.add(
            autorun((reader) => states.push(...source.input.read(reader).mcpServers.map((server) => server.state)))
        );
        for (const status of [
            McpServerStatus.Starting,
            McpServerStatus.Error,
            McpServerStatus.Starting,
            McpServerStatus.Ready,
            McpServerStatus.Starting
        ]) {
            servers[0] = { ...servers[0], status };
            changed.fire();
        }
        assert.deepStrictEqual(states, ['failed', 'failed', 'failed', 'failed', 'running', 'running']);
    });
});
