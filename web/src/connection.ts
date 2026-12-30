import type { Credentials, Operation, Reply, Workspace } from './protocol';

export function endpoint(address: string) {
    const url = new URL(address);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Enter only the server origin, for example https://api.example.com.');
    }
    if (
        url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    ) {
        throw new Error('Use HTTPS for remote servers.');
    }
    return url.origin;
}

function records(value: unknown): value is Record<string, unknown>[] {
    return Array.isArray(value) && value.every((item: unknown) => !!item && typeof item === 'object');
}

export async function discover(address: string, token: string): Promise<Workspace> {
    const response = await fetch(`${address}/v1/workspace`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
    });
    if (!response.ok) {
        throw new Error(response.status === 401 ? 'Check your access token.' : 'Cannot load workspace.');
    }
    const data: unknown = await response.json();
    if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        !('name' in data) ||
        typeof data.name !== 'string' ||
        !data.name ||
        /[\\/\0]/.test(data.name) ||
        !('status' in data) ||
        (data.status !== 'running' && data.status !== 'idle') ||
        ('sessions' in data && typeof data.sessions !== 'boolean') ||
        ('terminal' in data && typeof data.terminal !== 'boolean') ||
        ('gridcraft' in data && typeof data.gridcraft !== 'boolean')
    ) {
        throw new Error('Invalid workspace response.');
    }
    return {
        name: data.name,
        status: data.status,
        sessions: 'sessions' in data && data.sessions === true,
        terminal: 'terminal' in data && data.terminal === true,
        gridcraft: 'gridcraft' in data && data.gridcraft === true
    };
}

function isReply(value: unknown): value is Reply {
    if (!value || typeof value !== 'object') {
        return false;
    }
    if ('error' in value) {
        return typeof value.error === 'string' && (!('code' in value) || typeof value.code === 'string');
    }
    if ('ok' in value) {
        return value.ok === true;
    }
    if ('processes' in value) {
        return (
            (!('output' in value) || typeof value.output === 'string') &&
            records(value.processes) &&
            value.processes.every(
                (item) =>
                    typeof item?.id === 'string' &&
                    typeof item.name === 'string' &&
                    typeof item.attached === 'boolean' &&
                    Number.isInteger(item.pid) &&
                    Number.isInteger(item.started) &&
                    ['exit', 'rssKiB', 'cpuMs'].every((key) => !(key in item) || Number.isInteger(item[key]))
            )
        );
    }
    if ('changes' in value) {
        return (
            (!('branch' in value) || typeof value.branch === 'string') &&
            (!('output' in value) || typeof value.output === 'string') &&
            records(value.changes) &&
            value.changes.every(
                (item) =>
                    typeof item?.path === 'string' &&
                    !item.path.split('/').includes('..') &&
                    typeof item.index === 'string' &&
                    typeof item.working === 'string'
            )
        );
    }
    if ('hits' in value) {
        return (
            'limited' in value &&
            typeof value.limited === 'boolean' &&
            records(value.hits) &&
            value.hits.every(
                (hit) =>
                    typeof hit?.path === 'string' &&
                    !hit.path.split('/').includes('..') &&
                    (hit.text === undefined ||
                        (typeof hit.text === 'string' &&
                            Number.isInteger(hit.line) &&
                            Number.isInteger(hit.start) &&
                            Number.isInteger(hit.end)))
            )
        );
    }
    if ('directory' in value) {
        return (
            typeof value.directory === 'boolean' &&
            'mtime' in value &&
            typeof value.mtime === 'number' &&
            'ctime' in value &&
            typeof value.ctime === 'number' &&
            'size' in value &&
            typeof value.size === 'number'
        );
    }
    if ('entries' in value) {
        return (
            records(value.entries) &&
            value.entries.every((e) => typeof e?.name === 'string' && typeof e.directory === 'boolean')
        );
    }
    return (
        'revision' in value &&
        typeof value.revision === 'string' &&
        (!('text' in value) || typeof value.text === 'string') &&
        (!('data' in value) || typeof value.data === 'string')
    );
}

export class WorkspaceError extends Error {
    constructor(
        message: string,
        readonly code?: string
    ) {
        super(message);
    }
}

export class Connection {
    private socket: WebSocket;
    private queue = Promise.resolve();
    onChange?: (path: string, deleted: boolean) => void;
    private pending?: { resolve: (reply: Reply) => void; reject: (error: Error) => void };

    constructor(address: string, onClose: (event: CloseEvent) => void) {
        this.socket = new WebSocket(`${address.replace(/^http/, 'ws')}/v1/workspace`);
        this.socket.onmessage = (event: MessageEvent<string>) => {
            try {
                const value: unknown = JSON.parse(event.data);
                if (
                    value &&
                    typeof value === 'object' &&
                    'changed' in value &&
                    typeof value.changed === 'string' &&
                    'deleted' in value &&
                    typeof value.deleted === 'boolean'
                ) {
                    this.onChange?.(value.changed, value.deleted);
                    return;
                }
                if (!isReply(value)) {
                    throw new Error('Unexpected server response.');
                }
                if ('error' in value) {
                    throw new WorkspaceError(value.error, value.code);
                }
                this.pending?.resolve(value);
            } catch (error) {
                this.pending?.reject(error instanceof Error ? error : new Error('Invalid response.'));
            }
        };
        this.socket.onclose = (event) => {
            this.pending?.reject(new Error('Connection closed.'));
            onClose(event);
        };
    }

    send(message: Credentials | Operation) {
        const result = this.queue.then(() => this.request(message));
        this.queue = result.then(
            () => {},
            () => {}
        );
        return result;
    }

    private async request(message: Credentials | Operation) {
        if (this.pending || this.socket.readyState > WebSocket.OPEN) {
            throw new Error('Workspace unavailable. Try again.');
        }
        const timer = setTimeout(
            () => this.close(),
            'op' in message && ['git', 'stage', 'unstage', 'status'].includes(message.op) ? 70000 : 15000
        );
        try {
            return await new Promise<Reply>((resolve, reject) => {
                this.pending = { resolve, reject };
                const send = () => this.socket.send(JSON.stringify(message));
                if (this.socket.readyState === WebSocket.OPEN) {
                    send();
                } else {
                    this.socket.onopen = send;
                }
            });
        } finally {
            clearTimeout(timer);
            this.pending = undefined;
        }
    }

    close() {
        this.socket.close();
    }
}
