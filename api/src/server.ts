import { realpathSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { ServerWebSocket } from 'bun';
import type { Operation, Reply, Workspace } from './protocol';

type Client = ServerWebSocket<{ project?: Project; pending?: number; deadline?: Timer }>;
const projects = new Map<string, Project>();
const lifecycle = Bun.env.LIFECYCLE ?? 'persistent';
if (lifecycle !== 'managed' && lifecycle !== 'persistent') {
    throw new Error('LIFECYCLE must be managed or persistent.');
}
const managed = lifecycle === 'managed';
const idle = Number(Bun.env.IDLE_MS ?? (managed ? 30_000 : 1_800_000));
const token = Bun.env.VSWORK_TOKEN || crypto.randomUUID();
const origin = new URL(Bun.env.WEB_ORIGIN ?? 'http://127.0.0.1:5173').origin;
let shutdown: Timer | undefined;
let sequence = 0;

function scheduleShutdown() {
    if (managed && ![...projects.values()].some(p => p.clients.size)) {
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
            env: { PATH: Bun.env.PATH },
            ipc: ({ id, reply }: { id: number; reply: Reply }) => {
                for (const client of this.clients) {
                    if (client.data.pending === id) {
                        client.data.pending = undefined;
                        client.send(JSON.stringify(reply));
                        break;
                    }
                }
            }
        });
        child.exited.then(() => {
            if (this.worker === child) {
                this.worker = undefined;
                for (const client of this.clients) {
                    client.close(1011, 'Workspace exited');
                }
            }
        });
        return child;
    }

    attach(client: Client) {
        clearTimeout(shutdown);
        clearTimeout(this.timeout);
        this.worker ??= this.start();
        this.clients.add(client);
        client.data.project = this;
        this.send(client, { op: 'list', path: '' });
    }

    send(client: Client, request: Operation) {
        client.data.pending = ++sequence;
        this.worker!.send({ id: sequence, request });
    }

    detach(client: Client) {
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
    if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' || !('op' in value)) {
        return false;
    }
    return value.op === 'list' || value.op === 'read' || (value.op === 'save'
        && 'text' in value && typeof value.text === 'string'
        && 'revision' in value && typeof value.revision === 'string');
}

for (const path of process.argv.slice(2)) {
    const root = realpathSync(path);
    const name = basename(root);
    if (!name || projects.has(name) || !statSync(root).isDirectory()) {
        throw new Error('Provide directories with distinct names.');
    }
    projects.set(name, new Project(root));
}
if (!projects.size || !Number.isSafeInteger(idle) || idle < 1 || idle > 2147483647) {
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
        if (path === '/v1/workspace' && server.upgrade(req, { data: {} })) {
            return;
        }
        if (req.headers.get('authorization') !== `Bearer ${token}`) {
            return new Response(null, { status: 401, headers });
        }
        if (path === '/v1/workspaces') {
            const list = Array.from(projects, ([name, project]): Workspace => ({
                name, status: project.clients.size ? 'running' : project.worker ? 'idle' : 'stopped'
            }));
            return Response.json(list, { headers });
        }
        return new Response(null, { status: 404, headers });
    },
    websocket: {
        maxPayloadLength: 8 * 1024 * 1024,
        open(client) {
            client.data.deadline = setTimeout(() => client.close(1008), 5000);
        },
        message(client, raw) {
            try {
                const value: unknown = JSON.parse(raw.toString());
                const project = client.data.project;
                if (!project) {
                    const selected = value && typeof value === 'object' && 'token' in value && value.token === token
                        && 'workspace' in value && typeof value.workspace === 'string'
                        ? projects.get(value.workspace) : undefined;
                    if (selected) {
                        clearTimeout(client.data.deadline);
                        selected.attach(client);
                        return;
                    }
                } else if (!client.data.pending && operation(value)) {
                    project.send(client, value);
                    return;
                }
            } catch {
                client.close(1011);
                return;
            }
            client.close(1008);
        },
        close(client) {
            clearTimeout(client.data.deadline);
            client.data.project?.detach(client);
        }
    }
});
function stop() {
    for (const project of projects.values()) {
        project.worker?.kill();
    }
    server.stop(true);
    process.exit();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
scheduleShutdown();
console.log(`VSWork API ${server.url}`);
if (!Bun.env.VSWORK_TOKEN) {
    console.log(`Session token: ${token}`);
}
