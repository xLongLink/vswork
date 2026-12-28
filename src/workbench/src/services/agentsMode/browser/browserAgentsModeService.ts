/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  IAgentsModeService,
  NullAgentsModeService,
} from "../common/agentsMode.js";

registerSingleton(
  IAgentsModeService,
  NullAgentsModeService,
  InstantiationType.Delayed,
);
