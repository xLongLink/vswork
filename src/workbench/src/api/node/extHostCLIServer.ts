/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRandomIPCHandle } from "@vswork/core/parts/ipc/node/ipc.net.js";
import { ILogService } from "@vswork/platform/log/common/log.js";
import { CLIServerBase } from "@vswork/platform/remote/node/cliServer.js";
import { IExtHostCommands } from "../common/extHostCommands.js";

export * from "@vswork/platform/remote/node/cliServer.js";

export class CLIServer extends CLIServerBase {
  constructor(
    @IExtHostCommands commands: IExtHostCommands,
    @ILogService logService: ILogService,
  ) {
    super(commands, logService, createRandomIPCHandle());
  }
}
