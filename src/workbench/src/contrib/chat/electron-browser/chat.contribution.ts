/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ILocalGitService } from "@vswork/platform/git/common/localGitService.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import { registerSharedProcessRemoteService } from "@vswork/platform/ipc/electron-browser/services.js";
import { IPluginGitService } from "../common/plugins/pluginGitService.js";
import { NativePluginGitCommandService } from "./pluginGitCommandService.js";

registerSingleton(
  IPluginGitService,
  NativePluginGitCommandService,
  InstantiationType.Delayed,
);
registerSharedProcessRemoteService(ILocalGitService, "localGit");
