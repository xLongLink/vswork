/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findDevContainerSample } from '@vswork/agents/common/devContainerSamples.js';
import {
    resolveRemoteAgentHostEntryAuthority,
    sshAuthorityString
} from '@vswork/agents/common/remoteAgentHostAuthority.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { AGENT_HOST_SCHEME, LOCAL_AGENT_HOST_AUTHORITY } from '@vswork/platform/agentHost/common/agentHostUri.js';

import {
    isAgentHostProvider,
    LOCAL_AGENT_HOST_PROVIDER_ID,
    REMOTE_AGENT_HOST_PROVIDER_PREFIX
} from '../common/agentHostSessionsProvider.js';
import { ISessionsProvider } from '../common/sessionsProvider.js';

export { resolveRemoteAgentHostEntryAuthority, sshAuthorityString };

export interface IDevContainerSourceWorkspace {
    readonly folderUri: URI;
    readonly providerId: string;
}

export function resolveDevContainerSourceWorkspace(
    provider: ISessionsProvider | undefined
): IDevContainerSourceWorkspace | undefined {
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

export function resolveRemoteFolderUri(folderUri: URI): URI | undefined {
    if (findDevContainerSample(folderUri)) {
        throw new Error(
            localize(
                'devContainerSample.notPrepared',
                'Send the first prompt to prepare this Dev Container sample before opening it in the editor.'
            )
        );
    }
    if (folderUri.scheme !== AGENT_HOST_SCHEME) {
        return folderUri;
    }

    return folderUri.authority === LOCAL_AGENT_HOST_AUTHORITY ? folderUri : undefined;
}
