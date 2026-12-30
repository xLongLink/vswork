import { realpathSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { createInterface } from 'node:readline';

import type { ServerWebSocket } from 'bun';

import type { FileChange, Operation, Reply, Workspace } from './protocol';

type Client = ServerWebSocket<{
    project?: Project;
    pending?: number;
    deadline?: Timer;
    terminal: boolean;
    shell?: Bun.Subprocess;
}>;
const terminals = Bun.env.VSWORK_TERMINAL === '1' && process.platform === 'linux';
const gridcraft = Bun.env.VSWORK_GRIDCRAFT && realpathSync(Bun.env.VSWORK_GRIDCRAFT);
const projects = new Map<string, Project>();
const lifecycle = Bun.env.LIFECYCLE ?? 'persistent';
if (lifecycle !== 'managed' && lifecycle !== 'persistent') {
    throw new Error('LIFECYCLE must be managed or persistent.');
}
const managed = lifecycle === 'managed';
const desktop = managed && Bun.env.VSWORK_DESKTOP === '1';
const idle = Number(Bun.env.IDLE_MS ?? (managed ? 30_000 : 1_800_000));
const token = Bun.env.VSWORK_TOKEN || crypto.randomUUID();
const origin = new URL(Bun.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173').origin;
let shutdown: Timer | undefined;
let sequence = 0;

function scheduleShutdown() {
    if (managed && !desktop && ![...projects.values()].some((p) => p.clients.size)) {
        clearTimeout(shutdown);
        shutdown = setTimeout(stop, idle);
    }
}

class Project {
    clients = new Set<Client>();
    worker?: ReturnType<typeof this.start>;
    timeout?: Timer;

    constructor(readonly root: string) {}

    start() {
        const entry = join(import.meta.dir, `workspace${extname(import.meta.path)}`);
        const child = Bun.spawn([process.execPath, entry, this.root], {
            env: { PATH: Bun.env.PATH, TMPDIR: Bun.env.TMPDIR, VSWORK_GRIDCRAFT: gridcraft },
            ipc: (message: { id: number; reply: Reply } | FileChange) => {
                for (const client of this.clients) {
                    if (client.data.terminal) {
                        continue;
                    }
                    if ('changed' in message) {
                        client.send(JSON.stringify(message));
                    } else if (client.data.pending === message.id) {
                        client.data.pending = undefined;
                        client.send(JSON.stringify(message.reply));
                        break;
                    }
                }
            }
        });
        void child.exited.then(() => {
            if (this.worker === child) {
                this.worker = undefined;
                for (const client of this.clients) {
                    client.close(1011, 'Workspace exited');
                }
            }
        });
        return child;
    }

    attach(client: Client, command?: string[]) {
        clearTimeout(shutdown);
        clearTimeout(this.timeout);
        this.worker ??= this.start();
        this.clients.add(client);
        client.data.project = this;
        if (client.data.terminal) {
            const { HOME, USER, PATH, LANG, SHELL } = Bun.env;
            const shell = Bun.spawn(command ?? [SHELL || '/bin/sh', '-i'], {
                cwd: this.root,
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
            this.send(client, { op: 'list', path: '' });
        }
    }

    send(client: Client, request: Operation) {
        client.data.pending = ++sequence;
        this.worker!.send({ id: sequence, request });
    }

    detach(client: Client) {
        client.data.shell?.terminal?.close();
        client.data.shell?.kill();
        this.clients.delete(client);
        if (!this.clients.size) {
            this.timeout = setTimeout(() => {
                this.worker?.kill();
                this.worker = undefined;
            }, idle);
            scheduleShutdown();
        }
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

function register(path: string) {
    const root = realpathSync(path);
    const name = basename(root);
    if (projects.get(name)?.root === root) {
        return name;
    }
    if (!name || projects.has(name) || !statSync(root).isDirectory()) {
        throw new Error('Provide directories with distinct names.');
    }
    projects.set(name, new Project(root));
    return name;
}
for (const path of process.argv.slice(2)) {
    register(path);
}
if ((!desktop && !projects.size) || !Number.isSafeInteger(idle) || idle < 1 || idle > 2147483647) {
    throw new Error('Pass at least one workspace directory and a valid IDLE_MS.');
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
        if (path === '/v1/workspaces') {
            const list = Array.from(projects, ([name, project]): Workspace => ({
                name,
                status: project.clients.size ? 'running' : project.worker ? 'idle' : 'stopped',
                ...(terminals && { terminal: true }),
                ...(gridcraft && { gridcraft: true })
            }));
            return Response.json(list, { headers });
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
                const project = client.data.project;
                if (!project) {
                    const selected =
                        value &&
                        typeof value === 'object' &&
                        'token' in value &&
                        value.token === token &&
                        'workspace' in value &&
                        typeof value.workspace === 'string'
                            ? projects.get(value.workspace)
                            : undefined;
                    if (selected && value && typeof value === 'object') {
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
                        selected.attach(client, command);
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
                    project.send(client, value);
                    return;
                }
            } catch {
                client.close(1011, 'Workspace request failed');
                return;
            }
            client.close(1008, client.data.project ? 'Invalid workspace request' : 'Invalid credentials or workspace');
        },
        close(client) {
            clearTimeout(client.data.deadline);
            client.data.project?.detach(client);
        }
    }
});
function stop() {
    for (const project of projects.values()) {
        for (const client of project.clients) {
            client.data.shell?.kill();
        }
        project.worker?.kill();
    }
    void server.stop(true);
    process.exit();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
scheduleShutdown();
if (desktop) {
    const input = createInterface({ input: process.stdin });
    input.on('close', stop);
    input.on('line', (line) => {
        try {
            const path: unknown = JSON.parse(line);
            if (typeof path !== 'string') {
                throw new Error('Expected a directory.');
            }
            console.log(JSON.stringify({ origin: server.url.origin, workspace: register(path), token }));
        } catch {
            console.log(JSON.stringify({ error: 'Choose an accessible project with a distinct folder name.' }));
        }
    });
} else {
    console.log(`VSWork API ${server.url}`);
    if (!Bun.env.VSWORK_TOKEN) {
        console.log(`Session token: ${token}`);
    }
}
