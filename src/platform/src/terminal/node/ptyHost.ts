/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { IChannelClient } from '@vswork/core/parts/ipc/common/ipc.js';

export interface IPtyHostConnection {
    readonly client: IChannelClient;
    readonly store: DisposableStore;
    readonly onDidProcessExit: Event<{ code: number | null; signal: string | null }>;
}

export interface IPtyHostStarter extends IDisposable {
    readonly onRequestConnection?: Event<void>;
    readonly onWillShutdown?: Event<void>;

    /**
     * Creates a pty host and connects to it.
     */
    start(): IPtyHostConnection;
}
