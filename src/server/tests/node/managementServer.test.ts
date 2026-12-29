/* SPDX-License-Identifier: MIT */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Socket } from 'node:net';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { ClientConnectionEvent, IPCServer } from '@vswork/core/parts/ipc/common/ipc.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import {
    connectRemoteAgentManagement,
    PersistentConnectionEventType
} from '@vswork/platform/remote/common/remoteAgentConnection.js';
import { WebSocketRemoteConnection } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { RemoteSocketFactoryService } from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { SignService } from '@vswork/platform/sign/node/signService.js';
import { io } from 'socket.io-client';

import { ManagementServer } from '../../src/node/managementServer.js';
import { MandatoryServerConnectionToken } from '../../src/node/serverConnectionToken.js';

suite('Socket.IO management', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('rejects invalid credentials, mismatched builds and stale sessions before opening IPC', async () => {
        const server = createServer();
        let accepted = 0;
        const management = store.add(
            new ManagementServer(new MandatoryServerConnectionToken('secret'), 'current', 0, false, () => accepted++)
        );
        server.on('upgrade', (request, socket, head) => {
            assert(socket instanceof Socket);
            management.handleUpgrade(request, socket, head);
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        try {
            const address = server.address();
            assert(address && typeof address !== 'string');
            const session = generateUuid();
            for (const [auth, reason] of [
                [{ session, token: 'wrong' }, /unauthorized/i],
                [{ session, token: 'secret', commit: 'outdated' }, /version mismatch/i],
                [{ session, token: 'secret', resume: true }, /session unavailable/i]
            ] as const) {
                const client = io(`http://127.0.0.1:${address.port}`, {
                    transports: ['websocket'],
                    auth,
                    reconnection: false
                });
                try {
                    const error = await new Promise<Error>((resolve, reject) => {
                        client.once('connect_error', resolve);
                        client.once('connect', () => reject(new Error('Unexpected IPC access')));
                    });
                    assert.match(error.message, reason);
                } finally {
                    client.disconnect();
                }
            }
            assert.strictEqual(accepted, 0);
        } finally {
            server.close();
        }
    });

    test('keeps IPC calls and event subscriptions across a dropped connection without repeating writes', async function () {
        this.timeout(10000);
        const incoming = store.add(new Emitter<ClientConnectionEvent>());
        const ipc = store.add(new IPCServer(incoming.event));
        const changes = store.add(new Emitter<string>());
        const server = createServer();
        let transport: Socket | undefined;
        let writes = 0;
        ipc.registerChannel('workspace', {
            listen: () => changes.event as Event<never>,
            call<T>(_context: unknown, command: string, data: unknown) {
                if (command === 'write') {
                    writes++;
                    transport?.destroy();
                }
                return Promise.resolve(data as T);
            }
        });
        const management = store.add(
            new ManagementServer(
                new MandatoryServerConnectionToken('secret'),
                undefined,
                5000,
                false,
                (protocol, onDidClientDisconnect) => incoming.fire({ protocol, onDidClientDisconnect })
            )
        );
        server.on('upgrade', (request, socket, head) => {
            assert(socket instanceof Socket);
            transport = socket;
            management.handleUpgrade(request, socket, head);
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        try {
            const address = server.address();
            assert(address && typeof address !== 'string');
            const connectTo = new WebSocketRemoteConnection('127.0.0.1', address.port);
            const connection = store.add(
                await connectRemoteAgentManagement(
                    {
                        addressProvider: {
                            getAddress: () => Promise.resolve({ connectTo, connectionToken: 'secret' })
                        },
                        commit: undefined,
                        quality: undefined,
                        ipcLogger: null,
                        remoteSocketFactoryService: new RemoteSocketFactoryService(),
                        signService: new SignService(),
                        logService: new NullLogService()
                    },
                    'test',
                    'renderer'
                )
            );
            const channel = connection.client.getChannel('workspace');
            const events: string[] = [];
            store.add(channel.listen<string>('changed')((value) => events.push(value)));
            const lost = Event.toPromise(
                Event.filter(
                    connection.onDidStateChange,
                    (event) => event.type === PersistentConnectionEventType.ConnectionLost
                )
            );
            const payload = VSBuffer.alloc(2 * 1024 * 1024);
            payload.buffer.fill(123);
            const result = channel.call<VSBuffer>('write', payload);
            await lost;
            changes.fire('offline');
            const queued = channel.call('read', 'queued');
            assert.deepEqual((await result).buffer, payload.buffer);
            assert.strictEqual(await queued, 'queued');
            assert.deepEqual(events, ['offline']);
            assert.strictEqual(writes, 1);
            assert.strictEqual(ipc.connections.length, 1);
            const closed = Event.toPromise(ipc.onDidRemoveConnection);
            await connection.end();
            await closed;
        } finally {
            transport?.destroy();
            server.close();
        }
    });
});
