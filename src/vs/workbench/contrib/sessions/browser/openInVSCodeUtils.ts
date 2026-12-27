/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRemoteAgentHostEntry, IRemoteAgentHostService } from '../../../../platform/agentHost/common/remoteAgentHostService.js';
import { resolveRemoteAgentHostEntryAuthority, sshAuthorityString } from '../../../../platform/agentHost/common/remoteAgentHostAuthority.js';
import { ISessionsProvidersService } from './sessionsProvidersService.js';
import { isAgentHostProvider, LOCAL_AGENT_HOST_PROVIDER_ID, REMOTE_AGENT_HOST_PROVIDER_PREFIX } from '../common/agentHostSessionsProvider.js';
import { URI } from '../../../../base/common/uri.js';
import { AGENT_HOST_SCHEME, fromAgentHostUri, LOCAL_AGENT_HOST_AUTHORITY } from '../../../../platform/agentHost/common/agentHostUri.js';
import { Schemas } from '../../../../base/common/network.js';
import { ISessionsProvider } from '../common/sessionsProvider.js';
import { findDevContainerSample } from '../../../../platform/agentHost/common/devContainerSamples.js';
import { localize } from '../../../../nls.js';

export { resolveRemoteAgentHostEntryAuthority, sshAuthorityString };

export interface IDevContainerSourceWorkspace {
	readonly folderUri: URI;
	readonly providerId: string;
}

export function resolveDevContainerSourceWorkspace(provider: ISessionsProvider | undefined): IDevContainerSourceWorkspace | undefined {
	const folderUri = provider && isAgentHostProvider(provider) ? provider.devContainerSourceWorkspace : undefined;
	if (!folderUri) {
		return undefined;
	}
	if (folderUri.scheme === Schemas.file || findDevContainerSample(folderUri)) {
		return { folderUri, providerId: LOCAL_AGENT_HOST_PROVIDER_ID };
	}
	if (folderUri.scheme === AGENT_HOST_SCHEME) {
		return { folderUri, providerId: `${REMOTE_AGENT_HOST_PROVIDER_PREFIX}${folderUri.authority}` };
	}
	return undefined;
}

/**
 * Resolves the VS Code remote authority for the given session provider,
 * e.g. `ssh-remote+myhost` or `tunnel+myTunnel`.
 *
 * Returns `undefined` for local or WebSocket-only providers where no
 * VS Code remote extension can handle the connection.
 */
export function resolveRemoteAuthority(
	providerId: string,
	sessionsProvidersService: ISessionsProvidersService,
	remoteAgentHostService: IRemoteAgentHostService,
): string | undefined {
	const entry = getRemoteAgentHostEntry(providerId, sessionsProvidersService, remoteAgentHostService);
	return entry && resolveRemoteAgentHostEntryAuthority(entry);
}

function getRemoteAgentHostEntry(
	providerId: string,
	sessionsProvidersService: ISessionsProvidersService,
	remoteAgentHostService: IRemoteAgentHostService,
): IRemoteAgentHostEntry | undefined {
	const provider = sessionsProvidersService.getProvider(providerId);
	if (!provider || !isAgentHostProvider(provider) || !provider.remoteAddress) {
		return undefined;
	}
	return remoteAgentHostService.getEntryByAddress(provider.remoteAddress);
}

/** Resolves an Agent Host folder for the Editor window, or returns undefined when no remote resolver supports it. */
export function resolveRemoteFolderUri(
	folderUri: URI,
	providerId: string,
	sessionsProvidersService: ISessionsProvidersService,
	remoteAgentHostService: IRemoteAgentHostService,
): URI | undefined {
	if (findDevContainerSample(folderUri)) {
		throw new Error(localize('devContainerSample.notPrepared', "Send the first prompt to prepare this Dev Container sample before opening it in the editor."));
	}
	if (folderUri.scheme !== AGENT_HOST_SCHEME) {
		return folderUri;
	}

	const remoteAuthority = resolveRemoteAuthority(providerId, sessionsProvidersService, remoteAgentHostService);
	if (!remoteAuthority) {
		// Remote Agent Host filesystem connections belong to the originating window.
		return folderUri.authority === LOCAL_AGENT_HOST_AUTHORITY ? folderUri : undefined;
	}

	// eslint-disable-next-line local/code-agent-host-uri-mapping -- opens a wrapped host folder through the target window's remote authority
	return fromAgentHostUri(folderUri).with({ authority: remoteAuthority, scheme: Schemas.vscodeRemote });
}
