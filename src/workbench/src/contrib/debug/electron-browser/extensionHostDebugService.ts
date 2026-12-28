/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionHostDebugService } from "@vswork/platform/debug/common/extensionHostDebug.js";
import { registerMainProcessRemoteService } from "@vswork/platform/ipc/electron-browser/services.js";
import {
  ExtensionHostDebugChannelClient,
  ExtensionHostDebugBroadcastChannel,
} from "@vswork/platform/debug/common/extensionHostDebugIpc.js";

registerMainProcessRemoteService(
  IExtensionHostDebugService,
  ExtensionHostDebugBroadcastChannel.ChannelName,
  {
    channelClientCtor: ExtensionHostDebugChannelClient,
  },
);
