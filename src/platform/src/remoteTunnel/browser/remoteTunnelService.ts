/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';

import { InstantiationType, registerSingleton } from '../../instantiation/common/extensions.js';
import {
    ActiveTunnelMode,
    INACTIVE_TUNNEL_MODE,
    IRemoteTunnelService,
    IRemoteTunnelSession,
    TunnelMode,
    TunnelStates,
    TunnelStatus
} from '../common/remoteTunnel.js';

/**
 * Browser-safe Remote Tunnel service. Tunnel hosting requires the local CLI,
 * but discovery consumers still need the authoritative inactive state.
 */
export class BrowserRemoteTunnelService implements IRemoteTunnelService {
    declare readonly _serviceBrand: undefined;

    readonly onDidChangeTunnelStatus = Event.None;
    readonly onDidChangeMode = Event.None;
    readonly onDidTokenFailed = Event.None;

    getTunnelStatus(): Promise<TunnelStatus> {
        return Promise.resolve(TunnelStates.uninitialized);
    }

    getMode(): Promise<TunnelMode> {
        return Promise.resolve(INACTIVE_TUNNEL_MODE);
    }

    initialize(_mode: TunnelMode): Promise<TunnelStatus> {
        return Promise.resolve(TunnelStates.uninitialized);
    }

    startTunnel(_mode: ActiveTunnelMode): Promise<TunnelStatus> {
        return Promise.resolve(TunnelStates.uninitialized);
    }

    startSecondaryTunnel(_session: IRemoteTunnelSession): Promise<TunnelStatus> {
        return Promise.resolve(TunnelStates.uninitialized);
    }

    stopTunnel(): Promise<void> {
        return Promise.resolve();
    }

    promoteSecondaryTunnel(): Promise<TunnelMode> {
        return Promise.resolve(INACTIVE_TUNNEL_MODE);
    }

    stopSecondaryTunnel(): Promise<void> {
        return Promise.resolve();
    }

    getTunnelName(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
}

registerSingleton(IRemoteTunnelService, BrowserRemoteTunnelService, InstantiationType.Delayed);
