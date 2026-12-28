/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerMainProcessRemoteService } from "@vswork/platform/ipc/electron-browser/services.js";
import {
  IExtensionHostStarter,
  ipcExtensionHostStarterChannelName,
} from "@vswork/platform/extensions/common/extensionHostStarter.js";

registerMainProcessRemoteService(
  IExtensionHostStarter,
  ipcExtensionHostStarterChannelName,
);
