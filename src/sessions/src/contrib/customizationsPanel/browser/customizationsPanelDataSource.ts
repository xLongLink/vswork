/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { status } from '@vswork/core/browser/ui/aria/aria.js';
import { cancelOnDispose } from '@vswork/core/common/cancellation.js';
import { getErrorMessage, isCancellationError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { FileAccess } from '@vswork/core/common/network.js';
import {
    autorun,
    derived,
    derivedObservableWithCache,
    IObservable,
    IReader,
    observableFromEvent,
    observableSignalFromEvent
} from '@vswork/core/common/observable.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { McpServerStatus } from '@vswork/platform/agentHost/common/state/protocol/state.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { CustomizationMarketplaceConfiguration } from '@vswork/platform/customizationMarketplace/common/customizationMarketplaceSources.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { observableConfigValue } from '@vswork/platform/observable/common/platformObservableUtils.js';
import {
    getMcpServerDisplayLabel,
    IAgentHostCustomizationService
} from '@vswork/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { AICustomizationManagementEditor } from '@vswork/workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagementEditor.js';
import { AICustomizationManagementEditorInput } from '@vswork/workbench/contrib/chat/browser/aiCustomization/aiCustomizationManagementEditorInput.js';
import { ICopilotConnectorsService } from '@vswork/workbench/contrib/chat/browser/aiCustomization/copilotConnectorsService.js';
import {
    getAgentHostMcpServerGroup,
    getClientBundledMcpServerEntry,
    getMcpEntryGroup,
    getMcpInstalledEntryIcon,
    McpEntryGroup
} from '@vswork/workbench/contrib/chat/browser/aiCustomization/mcpListWidget.js';
import {
    AICustomizationManagementSection,
    IAICustomizationWorkspaceService
} from '@vswork/workbench/contrib/chat/common/aiCustomizationWorkspaceService.js';
import { isAgentHostTarget } from '@vswork/workbench/contrib/chat/common/chatSessionsService.js';
import { ICustomizationHarnessService } from '@vswork/workbench/contrib/chat/common/customizationHarnessService.js';
import { ICustomizationMarketplaceInstallService } from '@vswork/workbench/contrib/chat/common/customizationMarketplaceInstallService.js';
import { IMcpRegistry } from '@vswork/workbench/contrib/mcp/common/mcpRegistryTypes.js';
import { IMcpServer, IMcpService, IMcpWorkbenchService } from '@vswork/workbench/contrib/mcp/common/mcpTypes.js';
import { IAgentHostMcpServer } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';

import {
    CustomizationsPanelMcpServerState,
    ICustomizationsPanelInput,
    ICustomizationsPanelMcpServer,
    ICustomizationsPanelRow
} from '../common/customizationsPanelModel.js';

export interface ICustomizationsPanelDataSource {
    readonly input: IObservable<ICustomizationsPanelInput>;
    setEnabled(row: ICustomizationsPanelRow, enabled: boolean): Promise<void>;
    signIn(row: ICustomizationsPanelRow): Promise<void>;
    showOutput(row: ICustomizationsPanelRow): Promise<void>;
    showDetails(row: ICustomizationsPanelRow): Promise<void>;
    manage(row: ICustomizationsPanelRow): Promise<void>;
}

interface PanelTarget {
    readonly session: URI;
    readonly server: IAgentHostMcpServer;
    readonly localId: string | undefined;
}

interface IPanelState {
    readonly session: URI;
    readonly input: ICustomizationsPanelInput;
    readonly targets: ReadonlyMap<string, PanelTarget>;
}

const MCP_ID_PREFIX = 'mcp:';

function getSourceLabel(group: McpEntryGroup): string {
    switch (group) {
        case 'workspace':
            return localize('customizationsPanel.source.workspace', 'Workspace');
        case 'application':
            return localize('customizationsPanel.source.builtIn', 'Built-in');
        default:
            return localize('customizationsPanel.source.user', 'User');
    }
}

function getStartingMcpServerState(
    previous: CustomizationsPanelMcpServerState | undefined
): CustomizationsPanelMcpServerState {
    // Keep a failed server's status visible while the runtime retries it.
    return previous === 'failed' ? 'failed' : 'running';
}

function getHostMcpServerState(
    server: IAgentHostMcpServer,
    previous: CustomizationsPanelMcpServerState | undefined
): CustomizationsPanelMcpServerState {
    if (!server.enabled || server.waitingForSessionStart) {
        return 'stopped';
    }
    switch (server.status) {
        case McpServerStatus.AuthRequired:
            return server.authenticating ? 'running' : 'signInRequired';
        case McpServerStatus.Error:
            return 'failed';
        case McpServerStatus.Stopped:
            return 'stopped';
        case McpServerStatus.Starting:
            return getStartingMcpServerState(previous);
        default:
            return 'running';
    }
}

function getRuntimeServerIcon(server: IMcpServer | undefined, reader: IReader) {
    const icon = server?.serverMetadata.read(reader)?.icons.getUrl(20);
    return (
        icon && {
            dark: FileAccess.uriToBrowserUri(icon.dark),
            light: FileAccess.uriToBrowserUri(icon.light ?? icon.dark)
        }
    );
}

/** Reads the active session's MCP inventory and delegates session enablement to its owning service. */
export class CustomizationsPanelDataSource extends Disposable implements ICustomizationsPanelDataSource {
    private readonly _state: IObservable<IPanelState>;
    private readonly _connectorIcons: IObservable<ReadonlyMap<string, URI | undefined>>;
    readonly input: IObservable<ICustomizationsPanelInput>;

    constructor(
        @ICustomizationHarnessService
        private readonly _harnessService: ICustomizationHarnessService,
        @IAgentHostCustomizationService
        private readonly _agentHostCustomizations: IAgentHostCustomizationService,
        @IMcpService private readonly _mcpService: IMcpService,
        @IMcpWorkbenchService
        private readonly _mcpWorkbenchService: IMcpWorkbenchService,
        @IMcpRegistry private readonly _mcpRegistry: IMcpRegistry,
        @ICustomizationMarketplaceInstallService
        private readonly _marketplaceInstallService: ICustomizationMarketplaceInstallService,
        @IAICustomizationWorkspaceService
        private readonly _workspaceService: IAICustomizationWorkspaceService,
        @IEditorService private readonly _editorService: IEditorService,
        @INotificationService
        private readonly _notificationService: INotificationService,
        @ICopilotConnectorsService connectorsService: ICopilotConnectorsService,
        @IConfigurationService configurationService: IConfigurationService,
        @ILogService logService: ILogService
    ) {
        super();

        const customizationsChanged = observableSignalFromEvent(
            this,
            this._agentHostCustomizations.onDidChangeCustomizations
        );
        const connectorsEnabled = observableConfigValue(
            CustomizationMarketplaceConfiguration.CopilotConnectorsEnabled,
            false,
            configurationService
        );
        const catalogKnown = observableFromEvent(
            this,
            connectorsService.onDidChange,
            () => connectorsService.connectionStateKnown
        );
        const accountChanged = observableSignalFromEvent(this, connectorsService.onDidChangeAccount);
        const hostServers = derived(this, (reader) => {
            const session = this._harnessService.activeSessionResource.read(reader);
            customizationsChanged.read(reader);
            return isAgentHostTarget(session.scheme) ? this._agentHostCustomizations.getMcpServers(session) : [];
        });
        const hasConnectors = hostServers.map((servers) => servers.some((server) => !!server.connectorName));
        this._connectorIcons = observableFromEvent(
            this,
            connectorsService.onDidChange,
            () => new Map(connectorsService.connectors.map((connector) => [connector.name, connector.icon]))
        );
        this._register(
            autorun((reader) => {
                if (!hasConnectors.read(reader) || !connectorsEnabled.read(reader) || catalogKnown.read(reader)) {
                    return;
                }
                accountChanged.read(reader);
                const token = cancelOnDispose(reader.store);
                connectorsService.getConnectors(token).catch((error) => {
                    if (!isCancellationError(error)) {
                        logService.warn('[CustomizationsPanel] Unable to load connector artwork', error);
                    }
                });
            })
        );

        this._state = derivedObservableWithCache<IPanelState>(this, (reader, last) => {
            const session = this._harnessService.activeSessionResource.read(reader);
            customizationsChanged.read(reader);
            const targets = new Map<string, PanelTarget>();
            const previousStates = new Map(
                last && isEqual(last.session, session)
                    ? last.input.mcpServers.map((server) => [server.id, server.state] as const)
                    : []
            );
            if (!isAgentHostTarget(session.scheme)) {
                return { session, input: { sessionResource: session.toString(), mcpServers: [] }, targets };
            }
            const mcpServers = this._readHostItems(reader, session, hostServers.read(reader), targets, previousStates);
            return { session, input: { sessionResource: session.toString(), mcpServers }, targets };
        });
        this.input = this._state.map((state) => state.input);
    }

    private _readHostItems(
        reader: IReader,
        session: URI,
        servers: readonly IAgentHostMcpServer[],
        targets: Map<string, PanelTarget>,
        previousStates: ReadonlyMap<string, CustomizationsPanelMcpServerState>
    ): ICustomizationsPanelMcpServer[] {
        const installations = this._marketplaceInstallService.installations.read(reader);
        const localServers = this._mcpWorkbenchService.local;
        const runtimeServers = this._mcpService.servers.read(reader);
        const collections = this._mcpRegistry.collections.read(reader);

        return servers.map((server) => {
            const entry = getClientBundledMcpServerEntry(server, localServers, runtimeServers, collections);
            const localId =
                entry?.type === 'server-item'
                    ? entry.server.id
                    : entry?.type === 'builtin-item'
                      ? entry.localServer?.definition.id
                      : undefined;
            const record = installations.findByTarget({ kind: 'mcp', id: localId ?? server.id });
            const connectorIcon = server.connectorName
                ? (this._connectorIcons.read(reader).get(server.connectorName) ??
                  installations.findByTarget({ kind: 'copilotConnector', name: server.connectorName })?.resource.icon)
                : undefined;
            const blockedByPlugin =
                server.disabledReason?.source === 'plugin' ? server.disabledReason.plugin : undefined;
            const readOnlyReason = server.waitingForSessionStart
                ? localize('customizationsPanel.serverPending', 'Available when the session starts')
                : blockedByPlugin
                  ? localize(
                        'customizationsPanel.pluginDisabled',
                        'Disabled because the {0} plugin is off',
                        blockedByPlugin.name
                    )
                  : undefined;
            const id = MCP_ID_PREFIX + server.id;
            targets.set(id, { session, server, localId });
            return {
                id,
                name:
                    (server.displayName === undefined ? record?.resource.displayName : undefined) ??
                    getMcpServerDisplayLabel(server),
                icon:
                    connectorIcon ??
                    record?.resource.icon ??
                    (entry && getMcpInstalledEntryIcon(entry)) ??
                    getRuntimeServerIcon(entry?.localServer, reader),
                source:
                    server.sourcePluginName ??
                    (record && !record.uncatalogued
                        ? localize('customizationsPanel.source.marketplace', 'Marketplace')
                        : getSourceLabel(entry ? getMcpEntryGroup(entry) : getAgentHostMcpServerGroup(server))),
                enabled: server.enabled && !readOnlyReason,
                readOnlyReason,
                state: getHostMcpServerState(server, previousStates.get(id))
            };
        });
    }

    private _getTarget(row: ICustomizationsPanelRow): PanelTarget {
        const state = this._state.get();
        const target = state.input.sessionResource === row.sessionResource ? state.targets.get(row.id) : undefined;
        if (!target) {
            throw new Error(
                localize(
                    'customizationsPanel.serverUnavailable',
                    'This MCP server is no longer available in the selected session.'
                )
            );
        }
        return target;
    }

    async setEnabled(row: ICustomizationsPanelRow, enabled: boolean): Promise<void> {
        await this._run(async () => {
            const target = this._getTarget(row);
            const readOnlyReason = this.input.get().mcpServers.find((server) => server.id === row.id)?.readOnlyReason;
            if (readOnlyReason) {
                throw new Error(readOnlyReason);
            }
            await target.server.setEnabled(enabled);
            status(
                enabled
                    ? localize('customizationsPanel.turnedOnStatus', '{0} turned on for this session.', row.name)
                    : localize('customizationsPanel.turnedOffStatus', '{0} turned off for this session.', row.name)
            );
        });
    }

    async signIn(row: ICustomizationsPanelRow): Promise<void> {
        await this._run(async () => {
            const target = this._getTarget(row);
            await this._agentHostCustomizations.authenticateMcpServer(target.session, target.server.id);
        });
    }

    async showOutput(row: ICustomizationsPanelRow): Promise<void> {
        await this._run(async () => {
            const target = this._getTarget(row);
            await this._agentHostCustomizations.showMcpServerLog(target.session, target.server.id);
        });
    }

    async showDetails(row: ICustomizationsPanelRow): Promise<void> {
        await this._run(async () => {
            const target = this._getTarget(row);
            const pane = await this._openEditor(target.session);
            await pane?.revealInstalledCustomization({
                section: AICustomizationManagementSection.McpServers,
                name: target.server.name,
                mcpServerId: target.localId ?? target.server.id,
                mcpConnectorName: target.server.connectorName
            });
        });
    }

    async manage(row: ICustomizationsPanelRow): Promise<void> {
        await this._run(async () => {
            const target = this._getTarget(row);
            const pane = await this._openEditor(target.session);
            pane?.selectSectionById(AICustomizationManagementSection.McpServers);
        });
    }

    private async _openEditor(session: URI): Promise<AICustomizationManagementEditor | undefined> {
        const input = AICustomizationManagementEditorInput.getOrCreate();
        input.bindSession(session, this._harnessService, this._workspaceService);
        const targetLabels = this._workspaceService.activeTargetLabels?.get();
        input.setTargetLabels(
            targetLabels?.harness ?? this._harnessService.getActiveDescriptor().label,
            targetLabels?.workspace ?? this._workspaceService.activeProjectLabel.get(),
            targetLabels?.environment
        );
        const pane = await this._editorService.openEditor(input, { pinned: true });
        return pane instanceof AICustomizationManagementEditor ? pane : undefined;
    }

    private async _run(action: () => Promise<void>): Promise<void> {
        try {
            await action();
        } catch (error) {
            this._notificationService.error(error instanceof Error ? error : getErrorMessage(error));
        }
    }
}
