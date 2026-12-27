/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../../base/common/uri.js';
import { isCopilotAgentHostProvider, LOCAL_AGENT_HOST_SCHEME_PREFIX } from '../../../../../../platform/agentHost/common/agentHostSessionType.js';

export function getLocalAgentHostSessionProvider(sessionResource: URI): string | undefined {
	return sessionResource.scheme.startsWith(LOCAL_AGENT_HOST_SCHEME_PREFIX)
		? sessionResource.scheme.substring(LOCAL_AGENT_HOST_SCHEME_PREFIX.length) || undefined
		: undefined;
}

export function isLocalCopilotAgentHostSession(resource: URI): boolean {
	return isCopilotAgentHostProvider(getLocalAgentHostSessionProvider(resource));
}
