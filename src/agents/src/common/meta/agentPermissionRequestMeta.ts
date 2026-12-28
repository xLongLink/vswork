/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IAgentMetadataSource } from "@vswork/platform/agentHost/common/meta/metadata.js";
import { hasVSCodeToolCallMeta } from "@vswork/platform/agentHost/common/meta/vscode/agentToolCallMeta.js";
import {
  readPermissionRequestMeta,
  type IAgentPermissionRequestMeta,
} from "@vswork/platform/agentHost/common/meta/copilotd/agentPermissionRequestMeta.js";

export { AgentPermissionRequestKind } from "@vswork/platform/agentHost/common/meta/copilotd/agentPermissionRequestMeta.js";
export { withPermissionDiff } from "@vswork/platform/agentHost/common/meta/copilotd/agentPermissionRequestMeta.js";
export type { IAgentPermissionRequestMeta } from "@vswork/platform/agentHost/common/meta/copilotd/agentPermissionRequestMeta.js";

export function readAgentPermissionRequestMeta(
  source: IAgentMetadataSource,
): IAgentPermissionRequestMeta {
  return hasVSCodeToolCallMeta(source) ? {} : readPermissionRequestMeta(source);
}
