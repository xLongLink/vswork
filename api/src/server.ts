import { realpathSync, statSync } from 'node:fs';
import { basename } from 'node:path';

import type { ServerWebSocket } from 'bun';

import type { Operation, Workspace } from './protocol';
import { createWorkspace } from './workspace';

type Client = ServerWebSocket<{ pending?: boolean; deadline?: Timer; terminal: boolean; shell?: Bun.Subprocess }>;
const terminals = (Bun.env.VSWORK_TERMINAL ?? '1') === '1' && process.platform === 'linux';
const gridcraft = Bun.env.VSWORK_GRIDCRAFT;
if (gridcraft) Bun.env.VSWORK_GRIDCRAFT = realpathSync(gridcraft);
if (process.argv.length !== 3) throw new Error('Pass exactly one workspace directory.');
const root = realpathSync(process.argv[2]);
const name = basename(root);
if (!name || !statSync(root).isDirectory()) throw new Error('Invalid workspace directory.');
const clients = new Set<Client>();
const workspace = createWorkspace(root, (change) => {
    for (const client of clients) {
        if (!client.data.terminal) client.send(JSON.stringify(change));
    }
});
const lifecycle = Bun.env.LIFECYCLE ?? 'persistent';
if (lifecycle !== 'managed' && lifecycle !== 'persistent') {
    throw new Error('LIFECYCLE must be managed or persistent.');
}
const managed = lifecycle === 'managed';
const idle = Number(Bun.env.IDLE_MS ?? (managed ? 30_000 : 1_800_000));
const token = Bun.env.VSWORK_TOKEN || crypto.randomUUID();
const origin = new URL(Bun.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173').origin;
let shutdown: Timer | undefined;
if (!Number.isSafeInteger(idle) || idle < 1 || idle > 2147483647) throw new Error('Invalid IDLE_MS.');

function scheduleShutdown() {
    if (managed && !clients.size) shutdown = setTimeout(stop, idle);
}

async function send(client: Client, request: Operation) {
    client.data.pending = true;
    const reply = await workspace.handle(request);
    client.data.pending = false;
    if (clients.has(client)) client.send(JSON.stringify(reply));
}

function attach(client: Client, command?: string[]) {
    clearTimeout(shutdown);
    clients.add(client);
    if (client.data.terminal) {
        const { HOME, USER, PATH, LANG, SHELL } = Bun.env;
        const shell = Bun.spawn(command ?? [SHELL || '/bin/sh', '-i'], {
            cwd: root,
            env: { HOME, USER, PATH, LANG, SHELL, TERM: 'xterm-256color' },
            terminal: {
                data: (_, chunk) => {
                    client.send(chunk);
                }
            }
        });
        client.data.shell = shell;
        void shell.exited.then((code) => client.close(1000, String(code)));
    } else {
        void send(client, { op: 'list', path: '' });
    }
}

function operation(value: unknown): value is Operation {
    if (
        !value ||
        typeof value !== 'object' ||
        !('path' in value) ||
        typeof value.path !== 'string' ||
        !('op' in value)
    ) {
        return false;
    }
    switch (value.op) {
        case 'importSpreadsheet':
            return !!gridcraft;
        case 'git':
            return (
                terminals &&
                'action' in value &&
                typeof value.action === 'string' &&
                [
                    'diff',
                    'staged',
                    'history',
                    'blame',
                    'branches',
                    'create',
                    'switch',
                    'deleteBranch',
                    'commit',
                    'discard',
                    'fetch',
                    'pull',
                    'push',
                    'merge',
                    'ours',
                    'theirs'
                ].includes(value.action) &&
                (!('value' in value) ||
                    (typeof value.value === 'string' && value.value.length <= 16384 && !value.value.includes('\0')))
            );
        case 'status':
        case 'stage':
        case 'unstage':
            return terminals;
        case 'search':
            return (
                (!('pattern' in value) || (typeof value.pattern === 'string' && value.pattern.length < 8192)) &&
                Object.entries(value).every(
                    ([key, v]) =>
                        ['op', 'path', 'pattern'].includes(key) ||
                        (['regex', 'sensitive', 'word', 'ignore'].includes(key) && typeof v === 'boolean')
                )
            );
        case 'list':
        case 'read':
        case 'stat':
        case 'bytes':
        case 'mkdir':
        case 'delete':
            return true;
        case 'rename':
            return 'to' in value && typeof value.to === 'string';
        case 'write':
            return (
                'data' in value &&
                typeof value.data === 'string' &&
                'revision' in value &&
                (value.revision === null || typeof value.revision === 'string')
            );
        case 'save':
            return (
                'text' in value &&
                typeof value.text === 'string' &&
                'revision' in value &&
                typeof value.revision === 'string'
            );
        default:
            return false;
    }
}

const server = Bun.serve<Client['data']>({
    hostname: '127.0.0.1',
    port: Number(Bun.env.PORT ?? 8787),
    fetch(req, server) {
        const path = new URL(req.url).pathname;
        const from = req.headers.get('origin');
        if (from && from !== origin) {
            return new Response(null, { status: 403 });
        }
        const headers = {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Headers': 'Authorization',
            'Cache-Control': 'no-store'
        };
        if (req.method === 'OPTIONS') {
            return new Response(null, { headers });
        }
        if (path === '/v1/health') {
            return Response.json({ status: 'ok' }, { headers });
        }
        const terminal = path === '/v1/terminal' && terminals;
        if ((path === '/v1/workspace' || terminal) && server.upgrade(req, { data: { terminal } })) {
            return;
        }
        if (req.headers.get('authorization') !== `Bearer ${token}`) {
            return new Response(null, { status: 401, headers });
        }
        if (path === '/v1/workspace' || path === '/v1/workspaces') {
            const info: Workspace = {
                name,
                status: clients.size ? 'running' : 'idle',
                ...(terminals && { terminal: true }),
                ...(gridcraft && { gridcraft: true })
            };
            return Response.json(path === '/v1/workspaces' ? [info] : info, { headers });
        }
        return new Response(null, { status: 404, headers });
    },
    websocket: {
        maxPayloadLength: 24 * 1024 * 1024,
        backpressureLimit: 24 * 1024 * 1024,
        open(client) {
            client.data.deadline = setTimeout(() => client.close(1008), 5000);
        },
        message(client, raw) {
            try {
                const value: unknown = JSON.parse(raw.toString());
                if (!clients.has(client)) {
                    if (
                        value &&
                        typeof value === 'object' &&
                        'token' in value &&
                        value.token === token &&
                        'workspace' in value &&
                        value.workspace === name
                    ) {
                        let command: string[] | undefined;
                        if ('command' in value) {
                            if (
                                !client.data.terminal ||
                                !Array.isArray(value.command) ||
                                !value.command.length ||
                                !value.command.every((arg) => typeof arg === 'string')
                            ) {
                                client.close(1008);
                                return;
                            }
                            command = value.command;
                        }
                        clearTimeout(client.data.deadline);
                        attach(client, command);
                        return;
                    }
                } else if (client.data.terminal) {
                    const terminal = client.data.shell?.terminal;
                    if (terminal && value && typeof value === 'object') {
                        if ('input' in value && typeof value.input === 'string') {
                            terminal.write(value.input);
                            return;
                        }
                        if (
                            'columns' in value &&
                            'rows' in value &&
                            typeof value.columns === 'number' &&
                            typeof value.rows === 'number' &&
                            Number.isInteger(value.columns) &&
                            Number.isInteger(value.rows) &&
                            value.columns > 0 &&
                            value.rows > 0 &&
                            value.columns <= 1000 &&
                            value.rows <= 1000
                        ) {
                            terminal.resize(value.columns, value.rows);
                            return;
                        }
                    }
                } else if (!client.data.pending && operation(value)) {
                    void send(client, value);
                    return;
                }
            } catch {
                client.close(1011, 'Workspace request failed');
                return;
            }
            client.close(1008, clients.has(client) ? 'Invalid workspace request' : 'Invalid credentials or workspace');
        },
        close(client) {
            clearTimeout(client.data.deadline);
            client.data.shell?.terminal?.close();
            client.data.shell?.kill();
            if (clients.delete(client) && !clients.size) {
                workspace.closeWatchers();
                scheduleShutdown();
            }
        }
    }
});
function stop() {
    for (const client of clients) client.data.shell?.kill();
    void server.stop(true);
    process.exit();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
scheduleShutdown();
console.log(`VSWork API ${server.url}`);
if (!Bun.env.VSWORK_TOKEN) {
    console.log(`Session token: ${token}`);
}
