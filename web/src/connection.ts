import type { Credentials, Operation, Reply, Workspace } from './protocol';

export function endpoint(address: string) {
    const url = new URL(address);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Enter only the server origin, for example https://api.example.com.');
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
        throw new Error('Use HTTPS for remote servers.');
    }
    return url.origin;
}

export async function discover(address: string, token: string): Promise<Workspace[]> {
    const response = await fetch(`${address}/v1/workspaces`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
    });
    if (!response.ok) {
        throw new Error(response.status === 401 ? 'Check your access token.' : 'Cannot load workspaces.');
    }
    const data: unknown = await response.json();
    if (!Array.isArray(data) || !data.every(item => typeof item?.name === 'string'
        && ['stopped', 'idle', 'running'].includes(item.status))) {
        throw new Error('Invalid workspace list.');
    }
    return data;
}

function isReply(value: unknown): value is Reply {
    if (!value || typeof value !== 'object') {
        return false;
    }
    if ('error' in value) {
        return typeof value.error === 'string';
    }
    if ('entries' in value) {
        return Array.isArray(value.entries) && value.entries.every(e =>
            typeof e?.name === 'string' && typeof e.directory === 'boolean');
    }
    return 'text' in value && typeof value.text === 'string' && 'revision' in value && typeof value.revision === 'string';
}

export class Connection {
    private socket: WebSocket;
    private pending?: { resolve: (reply: Reply) => void; reject: (error: Error) => void };

    constructor(address: string, onClose: () => void) {
        this.socket = new WebSocket(`${address.replace(/^http/, 'ws')}/v1/workspace`);
        this.socket.onmessage = event => {
            try {
                const value: unknown = JSON.parse(event.data);
                if (!isReply(value)) {
                    throw new Error('Unexpected server response.');
                }
                if ('error' in value) {
                    throw new Error(value.error);
                }
                this.pending?.resolve(value);
            } catch (error) {
                this.pending?.reject(error instanceof Error ? error : new Error('Invalid response.'));
            }
        };
        this.socket.onclose = () => {
            this.pending?.reject(new Error('Connection closed.'));
            onClose();
        };
    }

    async send(message: Credentials | Operation) {
        if (this.pending || this.socket.readyState > WebSocket.OPEN) {
            throw new Error('Workspace unavailable. Try again.');
        }
        const timer = setTimeout(() => this.close(), 15000);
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
