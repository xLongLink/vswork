/* SPDX-License-Identifier: MIT */

import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableMap, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { isUUID } from '@vswork/core/common/uuid.js';
import { ManagementEvents, ManagementProtocol } from '@vswork/platform/remote/common/managementProtocol.js';
import { Server as Engine } from 'engine.io';
import { Server } from 'socket.io';

import type { ServerConnectionToken } from './serverConnectionToken.js';

class Session extends DisposableStore {
    readonly closed = this.add(new Emitter<void>());
    readonly protocol = this.add(new ManagementProtocol());
    expiry?: NodeJS.Timeout;
    disconnect?: () => void;

    override dispose(): void {
        clearTimeout(this.expiry);
        this.closed.fire();
        super.dispose();
    }
}

export class ManagementServer extends Disposable {
    private readonly sessions = this._register(new DisposableMap<string, Session>());
    private readonly io = new Server<ManagementEvents, ManagementEvents, Record<string, never>, { id: string }>({
        serveClient: false
    });

    constructor(
        token: ServerConnectionToken,
        commit: string | undefined,
        graceTime: number,
        compression: boolean,
        accept: (protocol: ManagementProtocol, closed: Event<void>) => void
    ) {
        super();
        this.io.bind(
            new Engine({
                transports: ['websocket'],
                perMessageDeflate: compression,
                maxHttpBufferSize: 100 * 1024 * 1024
            })
        );
        this._register(toDisposable(() => void this.io.close()));
        this.io.use((socket, next) => {
            const { auth } = socket.handshake;
            const id: unknown = auth.session;
            if (!token.validate(auth.token) || typeof id !== 'string' || !isUUID(id)) {
                return next(new Error('Unauthorized management connection'));
            }
            if (commit && auth.commit && auth.commit !== commit) {
                return next(new Error('Client refused: version mismatch'));
            }
            const previous = this.sessions.get(id);
            if (previous ? auth.resume !== true : auth.resume) {
                return next(new Error('Management session unavailable'));
            }
            socket.data.id = id;
            next();
        });
        this.io.on('connection', (socket) => {
            const { id } = socket.data;
            const previous = this.sessions.get(id);
            const session = previous ?? new Session();
            if (!previous) {
                this.sessions.set(id, session);
                accept(session.protocol, session.closed.event);
            }
            // A client can detect loss before the server's heartbeat times out.
            const old = session.disconnect;
            const disconnect = () => socket.disconnect(true);
            session.disconnect = disconnect;
            old?.();
            clearTimeout(session.expiry);
            session.expiry = undefined;
            session.protocol.attach(socket);
            socket.once('disconnect', (reason) => {
                if (session.disconnect !== disconnect || session.isDisposed) {
                    return;
                }
                session.disconnect = undefined;
                if (
                    !graceTime ||
                    reason === 'client namespace disconnect' ||
                    reason === 'server namespace disconnect'
                ) {
                    this.sessions.deleteAndDispose(id);
                } else {
                    session.expiry = setTimeout(() => this.sessions.deleteAndDispose(id), graceTime);
                }
            });
        });
    }

    handleUpgrade(req: IncomingMessage, socket: Socket, head: Buffer): void {
        this.io.engine.handleUpgrade(req, socket, head);
    }
}
