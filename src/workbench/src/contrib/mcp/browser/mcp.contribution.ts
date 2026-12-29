/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './mcpServices.js';
import { localize } from '@vswork/core/nls.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import * as jsonContributionRegistry from '@vswork/platform/jsonschemas/common/jsonContributionRegistry.js';
import { mcpAccessConfig, McpAccessValue } from '@vswork/platform/mcp/common/mcpManagement.js';
import {
    Extensions as QuickAccessExtensions,
    IQuickAccessRegistry
} from '@vswork/platform/quickinput/common/quickAccess.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import {
    ConfigurationKeyValuePairs,
    Extensions as ConfigurationMigrationExtensions,
    IConfigurationMigrationRegistry
} from '../../../common/configuration.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EditorExtensions } from '../../../common/editor.js';
import { mcpSchemaId } from '../../../services/configuration/common/configuration.js';
import { ChatContextKeys } from '../../chat/common/actions/chatContextKeys.js';
import { ExtensionMcpDiscovery } from '../common/discovery/extensionMcpDiscovery.js';
import { InstalledMcpServersDiscovery } from '../common/discovery/installedMcpServersDiscovery.js';
import { mcpDiscoveryRegistry } from '../common/discovery/mcpDiscovery.js';
import { RemoteNativeMpcDiscovery } from '../common/discovery/nativeMcpRemoteDiscovery.js';
import { PluginMcpDiscovery } from '../common/discovery/pluginMcpDiscovery.js';
import { WorkspaceDotMcpDiscovery } from '../common/discovery/workspaceDotMcpDiscovery.js';
import { CursorWorkspaceMcpDiscoveryAdapter } from '../common/discovery/workspaceMcpDiscoveryAdapter.js';
import { McpCommandIds } from '../common/mcpCommandIds.js';
import { mcpServerSchema } from '../common/mcpConfiguration.js';
import { McpContextKeysController } from '../common/mcpContextKeys.js';
import { McpLanguageModelToolContribution } from '../common/mcpLanguageModelToolContribution.js';
import { McpResourceFilesystem } from '../common/mcpResourceFilesystem.js';
import { McpAddContextContribution } from './mcpAddContextContribution.js';
import {
    AddConfigurationAction,
    EditStoredInput,
    InstallFromManifestAction,
    ListMcpServerCommand,
    McpAgentHostServerOptionsCommand,
    McpAuthenticateAgentHostServerCommand,
    McpBrowseCommand,
    McpBrowsePageCommand,
    McpBrowseResourcesCommand,
    McpConfigureSamplingModels,
    McpConfirmationServerOptionsCommand,
    MCPServerActionRendering,
    McpServerOptionsCommand,
    McpSkipCurrentAutostartCommand,
    McpStartPromptingServerCommand,
    OpenRemoteUserMcpResourceCommand,
    OpenUserMcpResourceCommand,
    OpenWorkspaceFolderMcpResourceCommand,
    OpenWorkspaceMcpResourceCommand,
    RemoveStoredInput,
    ResetMcpCachedTools,
    ResetMcpTrustCommand,
    RestartServer,
    SetOAuthClientSecret,
    ShowConfiguration,
    ShowInstalledMcpServersCommand,
    ShowOutput,
    StartServer,
    StopServer
} from './mcpCommands.js';
import { McpDiscovery } from './mcpDiscovery.js';
import { McpLanguageFeatures } from './mcpLanguageFeatures.js';
import { McpConfigMigrationContribution } from './mcpMigration.js';
import { McpResourceQuickAccess } from './mcpResourceQuickAccess.js';
import { McpServerConfigurationFormAccessibilityHelp } from './mcpServerConfigurationFormAccessibility.js';
import { McpServerEditor } from './mcpServerEditor.js';
import { McpServerEditorInput } from './mcpServerEditorInput.js';
import { MCPContextsInitialisation } from './mcpWorkbenchService.js';

AccessibleViewRegistry.register(new McpServerConfigurationFormAccessibilityHelp());

mcpDiscoveryRegistry.register(new SyncDescriptor(RemoteNativeMpcDiscovery));
mcpDiscoveryRegistry.register(new SyncDescriptor(InstalledMcpServersDiscovery));
mcpDiscoveryRegistry.register(new SyncDescriptor(ExtensionMcpDiscovery));
mcpDiscoveryRegistry.register(new SyncDescriptor(CursorWorkspaceMcpDiscoveryAdapter));
mcpDiscoveryRegistry.register(new SyncDescriptor(WorkspaceDotMcpDiscovery));
mcpDiscoveryRegistry.register(new SyncDescriptor(PluginMcpDiscovery));

registerWorkbenchContribution2('mcpDiscovery', McpDiscovery, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2('mcpContextKeys', McpContextKeysController, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2('mcpLanguageFeatures', McpLanguageFeatures, WorkbenchPhase.Eventually);
registerWorkbenchContribution2('mcpResourceFilesystem', McpResourceFilesystem, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(
    McpLanguageModelToolContribution.ID,
    McpLanguageModelToolContribution,
    WorkbenchPhase.AfterRestored
);

registerAction2(ListMcpServerCommand);
registerAction2(McpServerOptionsCommand);
registerAction2(McpAgentHostServerOptionsCommand);
registerAction2(McpAuthenticateAgentHostServerCommand);
registerAction2(McpConfirmationServerOptionsCommand);
registerAction2(ResetMcpTrustCommand);
registerAction2(ResetMcpCachedTools);
registerAction2(AddConfigurationAction);
registerAction2(InstallFromManifestAction);
registerAction2(RemoveStoredInput);
registerAction2(EditStoredInput);
registerAction2(SetOAuthClientSecret);
registerAction2(StartServer);
registerAction2(StopServer);
registerAction2(ShowOutput);
registerAction2(RestartServer);
registerAction2(ShowConfiguration);
registerAction2(McpBrowseCommand);
registerAction2(McpBrowsePageCommand);
registerAction2(OpenUserMcpResourceCommand);
registerAction2(OpenRemoteUserMcpResourceCommand);
registerAction2(OpenWorkspaceMcpResourceCommand);
registerAction2(OpenWorkspaceFolderMcpResourceCommand);
registerAction2(ShowInstalledMcpServersCommand);
registerAction2(McpBrowseResourcesCommand);
registerAction2(McpConfigureSamplingModels);
registerAction2(McpStartPromptingServerCommand);
registerAction2(McpSkipCurrentAutostartCommand);

registerWorkbenchContribution2('mcpActionRendering', MCPServerActionRendering, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2('mcpAddContext', McpAddContextContribution, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(MCPContextsInitialisation.ID, MCPContextsInitialisation, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    McpConfigMigrationContribution.ID,
    McpConfigMigrationContribution,
    WorkbenchPhase.Eventually
);

const jsonRegistry = Registry.as<jsonContributionRegistry.IJSONContributionRegistry>(
    jsonContributionRegistry.Extensions.JSONContribution
);
jsonRegistry.registerSchema(mcpSchemaId, mcpServerSchema);

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(McpServerEditor, McpServerEditor.ID, localize('mcpServer', 'MCP Server')),
    [new SyncDescriptor(McpServerEditorInput)]
);

Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess).registerQuickAccessProvider({
    ctor: McpResourceQuickAccess,
    prefix: McpResourceQuickAccess.PREFIX,
    when: ChatContextKeys.enabled,
    placeholder: localize('mcp.quickaccess.placeholder', 'Filter to an MCP resource'),
    helpEntries: [
        {
            description: localize('mcp.quickaccess.add', 'MCP Server Resources'),
            commandId: McpCommandIds.AddConfiguration
        }
    ]
});

Registry.as<IConfigurationMigrationRegistry>(
    ConfigurationMigrationExtensions.ConfigurationMigration
).registerConfigurationMigrations([
    {
        key: 'chat.mcp.enabled',
        migrateFn: (value, _accessor) => {
            const result: ConfigurationKeyValuePairs = [['chat.mcp.enabled', { value: undefined }]];
            if (value === true) {
                result.push([mcpAccessConfig, { value: McpAccessValue.All }]);
            }
            if (value === false) {
                result.push([mcpAccessConfig, { value: McpAccessValue.None }]);
            }
            return result;
        }
    }
]);
