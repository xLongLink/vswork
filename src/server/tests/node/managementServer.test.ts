/* SPDX-License-Identifier: MIT */

import assert from 'assert';
import { once } from 'events';
import { createServer } from 'http';
import { Socket } from 'net';

import { RemoteAgentHostTransport } from '@vswork/agents/common/state/remoteAgentHostTransport.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { ClientConnectionEvent, IPCServer } from '@vswork/core/parts/ipc/common/ipc.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ActionType } from '@vswork/platform/agentHost/common/state/sessionActions.js';
import {
    AhpClientNotification,
    AhpRequest,
    AhpServerNotification
} from '@vswork/platform/agentHost/common/state/sessionProtocol.js';
import { MessageKind, ResponsePartKind } from '@vswork/platform/agentHost/common/state/sessionState.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import {
    connectRemoteAgentManagement,
    ManagementPersistentConnection,
    PersistentConnectionEventType
} from '@vswork/platform/remote/common/remoteAgentConnection.js';
import { WebSocketRemoteConnection } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { RemoteSocketFactoryService } from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { SignService } from '@vswork/platform/sign/node/signService.js';
import { io } from 'socket.io-client';
import { WebSocket, WebSocketServer } from 'ws';

import { AgentHostChannel } from '../../src/node/agentHostChannel.js';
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
                    assert(reason.test(error.message), error.message);
                } finally {
                    client.disconnect();
                }
            }
            assert.strictEqual(accepted, 0);
        } finally {
            server.close();
        }
    });

    async function withManagement(
        run: (ipc: IPCServer, connection: ManagementPersistentConnection, drop: () => void) => Promise<void>
    ) {
        const incoming = store.add(new Emitter<ClientConnectionEvent>());
        const ipc = store.add(new IPCServer(incoming.event));
        const server = createServer();
        let transport: Socket | undefined;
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
            await run(ipc, connection, () => transport?.destroy());
            assert.strictEqual(ipc.connections.length, 1);
            const closed = Event.toPromise(ipc.onDidRemoveConnection);
            await connection.end();
            await closed;
        } finally {
            transport?.destroy();
            server.close();
        }
    }

    test('keeps IPC calls and event subscriptions across a dropped connection without repeating writes', async function () {
        this.timeout(10000);
        await withManagement(async (ipc, connection, drop) => {
            const changes = store.add(new Emitter<string>());
            let writes = 0;
            ipc.registerChannel('workspace', {
                listen: () => changes.event as Event<never>,
                call<T>(_context: unknown, command: string, data: unknown) {
                    if (command === 'write') {
                        writes++;
                        drop();
                    }
                    return Promise.resolve(data as T);
                }
            });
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
            assert.deepStrictEqual((await result).buffer, payload.buffer);
            assert.strictEqual(await queued, 'queued');
            assert.deepStrictEqual(events, ['offline']);
            assert.strictEqual(writes, 1);
        });
    });

    test('rejects an unconfigured agent host without closing management', async () => {
        await withManagement(async (ipc, connection) => {
            ipc.registerChannel('agentHost', new AgentHostChannel(undefined));
            const agent = store.add(new RemoteAgentHostTransport(connection.client, connection.onDidStateChange));
            await assert.rejects(agent.connect(), /Unable to connect/);
            assert.strictEqual(connection.isConnected, true);
        });
    });

    test('delivers an agent reply produced offline and a follow-up turn on the same provider session', async function () {
        this.timeout(10000);
        const provider = new WebSocketServer({ host: '127.0.0.1', port: 0 });
        await once(provider, 'listening');
        try {
            const address = provider.address();
            assert(address && typeof address !== 'string');
            const prompts: string[] = [];
            let sessions = 0;
            provider.on('connection', () => sessions++);
            await withManagement(async (ipc, connection, drop) => {
                ipc.registerChannel('agentHost', new AgentHostChannel(`ws://127.0.0.1:${address.port}`));
                const agent = store.add(new RemoteAgentHostTransport(connection.client, connection.onDidStateChange));
                const accepted = new Promise<WebSocket>((resolve) => provider.once('connection', resolve));
                await agent.connect();
                const peer = await accepted;
                const request: AhpRequest<'initialize'> = {
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'initialize',
                    params: { channel: 'ahp-root://', clientId: 'test', protocolVersions: ['0.1.0'] }
                };
                const initialized = Event.toPromise(agent.onMessage);
                const handshake = once(peer, 'message');
                agent.send(request);
                assert.strictEqual(String((await handshake)[0]), JSON.stringify(request));
                peer.send(
                    JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '0.1.0', serverSeq: 0 } })
                );
                assert.deepStrictEqual(await initialized, {
                    jsonrpc: '2.0',
                    id: 1,
                    result: { protocolVersion: '0.1.0', serverSeq: 0 }
                });

                const replies: string[] = [];
                store.add(
                    agent.onMessage((message) => {
                        if ('method' in message && message.method === 'action') {
                            const action = message.params.action;
                            if (
                                action.type === ActionType.ChatResponsePart &&
                                action.part.kind === ResponsePartKind.Markdown
                            ) {
                                replies.push(action.part.content);
                            }
                        }
                    })
                );
                const channel = 'ahp-chat://local/test';
                let serverSeq = 0;
                const respond = (action: AhpServerNotification<'action'>['params']['action']) => {
                    const message: AhpServerNotification<'action'> = {
                        jsonrpc: '2.0',
                        method: 'action',
                        params: { channel, serverSeq: ++serverSeq, origin: undefined, action }
                    };
                    peer.send(JSON.stringify(message));
                };
                for (const [index, text] of ['Remember violet', 'What color?'].entries()) {
                    const turnId = String(index + 1);
                    const turn: AhpClientNotification<'dispatchAction'> = {
                        jsonrpc: '2.0',
                        method: 'dispatchAction',
                        params: {
                            channel,
                            clientSeq: index + 1,
                            action: {
                                type: ActionType.ChatTurnStarted,
                                turnId,
                                startedAt: new Date().toISOString(),
                                message: { text, origin: { kind: MessageKind.User } }
                            }
                        }
                    };
                    const received = once(peer, 'message');
                    const complete = Event.toPromise(
                        Event.filter(
                            agent.onMessage,
                            (msg) =>
                                'method' in msg &&
                                msg.method === 'action' &&
                                msg.params.action.type === ActionType.ChatTurnComplete &&
                                msg.params.action.turnId === turnId
                        )
                    );
                    agent.send(turn);
                    const raw = String((await received)[0]);
                    const input: unknown = JSON.parse(raw);
                    assert.deepStrictEqual(input, turn);
                    assert(input.params.action.type === ActionType.ChatTurnStarted);
                    prompts.push(input.params.action.message.text);
                    if (index === 0) {
                        const lost = Event.toPromise(
                            Event.filter(
                                connection.onDidStateChange,
                                (e) => e.type === PersistentConnectionEventType.ConnectionLost
                            )
                        );
                        drop();
                        await lost;
                        assert.strictEqual(connection.isConnected, false);
                    }
                    const content = prompts.length === 1 ? 'Saved.' : prompts[0].split(' ')[1];
                    respond({
                        type: ActionType.ChatResponsePart,
                        turnId,
                        part: { kind: ResponsePartKind.Markdown, id: turnId, content }
                    });
                    respond({ type: ActionType.ChatTurnComplete, turnId, duration: 1 });
                    await complete;
                }
                assert.deepStrictEqual(replies, ['Saved.', 'violet']);
                assert.strictEqual(sessions, 1);
                const closed = once(peer, 'close');
                agent.dispose();
                await closed;
            });
        } finally {
            for (const peer of provider.clients) {
                peer.terminate();
            }
            provider.close();
        }
    });
});
