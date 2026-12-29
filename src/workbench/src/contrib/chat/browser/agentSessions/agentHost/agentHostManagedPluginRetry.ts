/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const AGENT_HOST_RETRY_MANAGED_PLUGINS_COMMAND_ID = 'workbench.action.chat.agentHost.retryManagedPlugins';

/**
 * The chat whose plugin preparation failed, carried as the argument of the
 * Retry link. The session and chat are the host's opaque backend resources.
 */
export interface IAgentHostManagedPluginRetryTarget {
    readonly provider: string;
    readonly session: string;
    readonly chat: string;
}
