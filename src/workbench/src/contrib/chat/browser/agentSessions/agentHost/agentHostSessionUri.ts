/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    isCopilotAgentHostProvider,
    LOCAL_AGENT_HOST_SCHEME_PREFIX
} from '@vswork/agents/common/agentHostSessionType.js';
import { URI } from '@vswork/core/common/uri.js';

export function getLocalAgentHostSessionProvider(sessionResource: URI): string | undefined {
    return sessionResource.scheme.startsWith(LOCAL_AGENT_HOST_SCHEME_PREFIX)
        ? sessionResource.scheme.substring(LOCAL_AGENT_HOST_SCHEME_PREFIX.length) || undefined
        : undefined;
}

export function isLocalCopilotAgentHostSession(resource: URI): boolean {
    return isCopilotAgentHostProvider(getLocalAgentHostSessionProvider(resource));
}
