/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ConnectionInfo, IRemoteTunnelSession } from './remoteTunnel.js';

export interface Uninitialized {
    readonly type: 'uninitialized';
}
export interface Connecting {
    readonly type: 'connecting';
    readonly progress?: string;
}
export interface Connected {
    readonly type: 'connected';
    readonly info: ConnectionInfo;
    readonly serviceInstallFailed: boolean;
}
export interface Disconnected {
    readonly type: 'disconnected';
    readonly onTokenFailed?: IRemoteTunnelSession;
}
export const disconnected = (onTokenFailed?: IRemoteTunnelSession): Disconnected => ({
    type: 'disconnected',
    onTokenFailed
});
export const connected = (info: ConnectionInfo, serviceInstallFailed: boolean): Connected => ({
    type: 'connected',
    info,
    serviceInstallFailed
});
export const connecting = (progress?: string): Connecting => ({ type: 'connecting', progress });
export const uninitialized: Uninitialized = { type: 'uninitialized' };
