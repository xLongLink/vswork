/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IExtensionHostDebugService } from '@vswork/platform/debug/common/extensionHostDebug.js';
import {
    ExtensionHostDebugBroadcastChannel,
    ExtensionHostDebugChannelClient
} from '@vswork/platform/debug/common/extensionHostDebugIpc.js';
import { registerMainProcessRemoteService } from '@vswork/platform/ipc/electron-browser/services.js';

registerMainProcessRemoteService(IExtensionHostDebugService, ExtensionHostDebugBroadcastChannel.ChannelName, {
    channelClientCtor: ExtensionHostDebugChannelClient
});
