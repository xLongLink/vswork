/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  ITerminalSandboxService,
  TerminalSandboxService,
} from "../common/terminalSandboxService.js";

registerSingleton(
  ITerminalSandboxService,
  TerminalSandboxService,
  InstantiationType.Delayed,
);
