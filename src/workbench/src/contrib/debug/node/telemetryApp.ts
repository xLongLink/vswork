/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { handleAsync } from "@vswork/core/common/errors.js";
import { Server } from "@vswork/core/parts/ipc/node/ipc.cp.js";
import { TelemetryAppenderChannel } from "@vswork/platform/telemetry/common/telemetryIpc.js";
import { OneDataSystemAppender } from "@vswork/platform/telemetry/node/1dsAppender.js";

const metadata: unknown = JSON.parse(process.argv[3]);
if (!metadata || typeof metadata !== "object" || Array.isArray(metadata))
  throw new TypeError("Invalid telemetry metadata");
const appender = new OneDataSystemAppender(
  undefined,
  false,
  process.argv[2],
  { ...metadata },
  process.argv[4],
);
process.once(
  "exit",
  handleAsync(() => appender.flush()),
);

const channel = new TelemetryAppenderChannel([appender]);
const server = new Server("telemetry");
server.registerChannel("telemetryAppender", channel);
