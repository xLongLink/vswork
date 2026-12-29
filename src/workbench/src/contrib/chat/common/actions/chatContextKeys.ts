/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ContextKeyExpr } from "@vswork/platform/contextkey/common/contextkey.js";
import { ChatModeKind } from "../constants.js";
import * as ChatContextKeys from "./chatContextKeyDefinitions.js";
export { ChatContextKeys };

const inEditingMode = ContextKeyExpr.or(
  ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Edit),
  ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Agent),
);

/**
 * True when the locked coding agent is an Agent Host session.
 * These sessions use {@link AgentHostSnapshotController} which supports checkpoint-based restore.
 */
const isAgentHostSession =
  ChatContextKeys.chatIsAgentHostSession.isEqualTo(true);

/**
 * True when an agent session item (e.g. in the sessions viewer) is an agent
 * host session (agent-host-* or remote-*). Keyed on {@link ChatContextKeys.agentSessionType}
 * rather than the locked coding agent, for use in session item menus and keybindings.
 */
const isAgentHostSessionItem = ContextKeyExpr.or(
  ContextKeyExpr.regex(ChatContextKeys.agentSessionType.key, /^agent-host-/),
  ContextKeyExpr.regex(ChatContextKeys.agentSessionType.key, /^remote-/),
);
export const ChatContextKeyExprs = {
  inEditingMode,
  isAgentHostSession,
  isAgentHostSessionItem,
};
