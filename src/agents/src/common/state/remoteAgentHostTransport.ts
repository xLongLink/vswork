/* SPDX-License-Identifier: MIT */

import { DeferredPromise } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IChannel, IChannelClient } from '@vswork/core/parts/ipc/common/ipc.js';
import type { ProtocolMessage } from '@vswork/platform/agentHost/common/state/sessionProtocol.js';
import {
    PersistentConnectionEvent,
    PersistentConnectionEventType
} from '@vswork/platform/remote/common/remoteAgentConnection.js';

import { IClientTransport, parseProtocolMessage } from './sessionTransport.js';

// The management channel owns retry and replay. A temporary connection loss
// must not restart an agent turn or tear down the provider's session.
export class RemoteAgentHostTransport extends Disposable implements IClientTransport {
    private readonly id = generateUuid();
    private readonly messages = this._register(new Emitter<ProtocolMessage>());
    readonly onMessage = this.messages.event;
    private readonly closed = this._register(new Emitter<void>());
    readonly onClose = this.closed.event;
    private readonly channel: IChannel;
    private ready?: DeferredPromise<void>;

    constructor(client: IChannelClient, state: Event<PersistentConnectionEvent>) {
        super();
        this.channel = client.getChannel('agentHost');
        this._register(
            state((event) => {
                if (event.type === PersistentConnectionEventType.ReconnectionPermanentFailure) {
                    this.dispose();
                }
            })
        );
    }

    connect(): Promise<void> {
        if (this._store.isDisposed) {
            return Promise.reject(new Error('Agent host transport closed'));
        }
        if (!this.ready) {
            const ready = (this.ready = new DeferredPromise<void>());
            const stream = this.channel.listen<unknown>('connect', this.id);
            this._register(
                stream((data) => {
                    if (data === true) {
                        void ready.complete();
                        return;
                    }
                    if (typeof data === 'string') {
                        try {
                            const message = parseProtocolMessage(data);
                            if (isProtocolEnvelope(message)) {
                                this.messages.fire(message);
                                return;
                            }
                        } catch {
                            // Malformed JSON ends this provider stream only.
                        }
                    }
                    this.dispose();
                })
            );
        }
        return this.ready.p;
    }

    send(message: Parameters<IClientTransport['send']>[0]): void {
        if (!this.ready?.isResolved || this._store.isDisposed) {
            throw new Error('Agent host is not connected');
        }
        this.channel.call('send', [this.id, JSON.stringify(message)]).catch(() => this.dispose());
    }

    override dispose(): void {
        if (!this._store.isDisposed) {
            if (this.ready && !this.ready.isSettled) {
                void this.ready.error(new Error('Unable to connect to the workspace agent host'));
            }
            this.closed.fire();
            super.dispose();
        }
    }
}

function isProtocolEnvelope(value: unknown): value is ProtocolMessage {
    if (!value || typeof value !== 'object' || !('jsonrpc' in value) || value.jsonrpc !== '2.0') {
        return false;
    }
    if ('id' in value && !Number.isSafeInteger(value.id)) {
        return false;
    }
    return 'method' in value
        ? typeof value.method === 'string' && 'params' in value && !!value.params && typeof value.params === 'object'
        : 'id' in value && ('result' in value || 'error' in value);
}
