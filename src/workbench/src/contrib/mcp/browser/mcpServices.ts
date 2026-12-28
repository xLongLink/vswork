/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  IMcpCopilotGlobalConfigurationService,
  McpCopilotGlobalConfigurationService,
} from "../common/mcpCopilotGlobalConfigurationService.js";
import {
  IMcpDevModeDebugging,
  McpDevModeDebugging,
} from "../common/mcpDevMode.js";
import { McpRegistry } from "../common/mcpRegistry.js";
import { IMcpRegistry } from "../common/mcpRegistryTypes.js";
import {
  IMcpSandboxService,
  McpSandboxService,
} from "../common/mcpSandboxService.js";
import { McpSamplingService } from "../common/mcpSamplingService.js";
import { McpService } from "../common/mcpService.js";
import {
  IMcpElicitationService,
  IMcpSamplingService,
  IMcpService,
  IMcpWorkbenchService,
} from "../common/mcpTypes.js";
import { McpElicitationService } from "./mcpElicitationService.js";
import { McpWorkbenchService } from "./mcpWorkbenchService.js";

registerSingleton(IMcpRegistry, McpRegistry, InstantiationType.Delayed);
registerSingleton(
  IMcpCopilotGlobalConfigurationService,
  McpCopilotGlobalConfigurationService,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpSandboxService,
  McpSandboxService,
  InstantiationType.Delayed,
);
registerSingleton(IMcpService, McpService, InstantiationType.Delayed);
registerSingleton(
  IMcpWorkbenchService,
  McpWorkbenchService,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpDevModeDebugging,
  McpDevModeDebugging,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpSamplingService,
  McpSamplingService,
  InstantiationType.Delayed,
);
registerSingleton(
  IMcpElicitationService,
  McpElicitationService,
  InstantiationType.Delayed,
);
