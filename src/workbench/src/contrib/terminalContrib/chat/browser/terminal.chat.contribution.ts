/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { ITerminalChatService } from "../../../terminal/browser/terminal.js";
import { TerminalChatService } from "./terminalChatService.js";
import {
  ITerminalChatSessionResolver,
  TerminalChatSessionResolver,
} from "./terminalChatSessionResolver.js";

registerSingleton(
  ITerminalChatService,
  TerminalChatService,
  InstantiationType.Delayed,
);
registerSingleton(
  ITerminalChatSessionResolver,
  TerminalChatSessionResolver,
  InstantiationType.Delayed,
);
