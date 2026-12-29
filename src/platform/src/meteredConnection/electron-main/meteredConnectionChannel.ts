/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { MeteredConnectionCommand } from '../common/meteredConnectionIpc.js';
import { MeteredConnectionMainService } from './meteredConnectionMainService.js';

/**
 * IPC channel implementation for the metered connection service.
 */
export class MeteredConnectionChannel implements IServerChannel {
    constructor(private readonly service: MeteredConnectionMainService) {}

    public listen<T>(_: unknown, event: string): Event<T>;
    public listen(_: unknown, event: string): Event<boolean> {
        switch (event) {
            case MeteredConnectionCommand.OnDidChangeIsConnectionMetered:
                return this.service.onDidChangeIsConnectionMetered;
            default:
                throw new Error(`Event not found: ${event}`);
        }
    }

    public call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
    public call(_: unknown, command: string, arg?: unknown): Promise<boolean | void> {
        return asPromise(() => {
            switch (command) {
                case MeteredConnectionCommand.IsConnectionMetered:
                    return this.service.isConnectionMetered;
                case MeteredConnectionCommand.SetIsBrowserConnectionMetered:
                    if (typeof arg !== 'boolean') throw new Error('Invalid metered connection state');
                    return this.service.setIsBrowserConnectionMetered(arg);
                default:
                    throw new Error(`Call not found: ${command}`);
            }
        });
    }
}
