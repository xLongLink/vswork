/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, IObservable } from '@vswork/core/common/observable.js';

import type { IAgentHostDevTunnel } from '../../src/common/meta/agentHostDevTunnelMeta.js';
import type { IGitHubEnvironmentDevTunnelService } from '../../src/common/missionControlEnvironment.js';

/** Shares no GitHub environment through a Dev Tunnel. */
export class NullGitHubEnvironmentDevTunnelService implements IGitHubEnvironmentDevTunnelService {
    declare readonly _serviceBrand: undefined;
    readonly tunnelIds: IObservable<ReadonlySet<string>> = constObservable(new Set());
    readonly pairedTunnelIds: IObservable<ReadonlySet<string>> = constObservable(new Set());
    getSharingAvailability(): undefined {
        return undefined;
    }
    getTunnel(): IAgentHostDevTunnel | undefined {
        return undefined;
    }
    share(): Promise<IAgentHostDevTunnel> {
        return Promise.reject(new Error('Dev Tunnel sharing is unavailable'));
    }
    requestSignIn(): Promise<void> {
        return Promise.reject(new Error('Dev Tunnel sharing is unavailable'));
    }
    confirmDisconnect(): Promise<boolean> {
        return Promise.resolve(true);
    }
    registerKeepTunnelHandler(_handler: (address: string, tunnelId: string) => void): IDisposable {
        return Disposable.None;
    }
}
