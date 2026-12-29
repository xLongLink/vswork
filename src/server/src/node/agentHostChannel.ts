/* SPDX-License-Identifier: MIT */

import { Event } from '@vswork/core/common/event.js';
import { Disposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isUUID } from '@vswork/core/common/uuid.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { WebSocket } from 'ws';

// One channel per logical management session. Only the server selects the
// upstream endpoint; the client cannot use this channel as a general proxy.
export class AgentHostChannel implements IServerChannel<unknown> {
    private readonly connections = new Map<string, WebSocket>();

    constructor(private readonly endpoint: string | undefined) {}

    listen<T>(_ctx: unknown, event: string, id: unknown): Event<T> {
        const connect: Event<string | boolean> = (listener) => {
            if (
                event !== 'connect' ||
                typeof id !== 'string' ||
                !isUUID(id) ||
                this.connections.has(id) ||
                !this.endpoint
            ) {
                listener(false);
                return Disposable.None;
            }
            let socket: WebSocket;
            try {
                socket = new WebSocket(this.endpoint, { handshakeTimeout: 10000 });
            } catch {
                listener(false);
                return Disposable.None;
            }
            this.connections.set(id, socket);
            socket.on('open', () => listener(true));
            socket.on('message', (data) => {
                if (Buffer.isBuffer(data)) {
                    listener(data.toString('utf8'));
                } else {
                    socket.terminate();
                }
            });
            socket.on('error', () => socket.terminate());
            socket.on('close', () => {
                this.connections.delete(id);
                listener(false);
            });
            return toDisposable(() => {
                socket.removeAllListeners('message');
                socket.removeAllListeners('open');
                socket.removeAllListeners('close');
                if (this.connections.get(id) === socket) {
                    this.connections.delete(id);
                }
                socket.terminate();
            });
        };
        return connect as Event<T>;
    }

    async call<T>(_ctx: unknown, command: string, arg: unknown): Promise<T> {
        if (command !== 'send' || !Array.isArray(arg) || typeof arg[0] !== 'string' || typeof arg[1] !== 'string') {
            throw new Error('Invalid agent host message');
        }
        const socket = this.connections.get(arg[0]);
        if (socket?.readyState !== WebSocket.OPEN) {
            throw new Error('Agent host disconnected');
        }
        const text = arg[1];
        await new Promise<void>((resolve, reject) => socket.send(text, (error) => (error ? reject(error) : resolve())));
        return undefined as T;
    }
}
