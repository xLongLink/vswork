import { expect, test } from 'bun:test';

import { Connection, discover, endpoint } from '../src/connection';

test('requires encrypted transport outside loopback', () => {
    expect(() => endpoint('http://workspace.example')).toThrow('HTTPS');
    expect(() => endpoint('https://workspace.example/subpath')).toThrow('origin');
    expect(endpoint('https://workspace.example/')).toBe('https://workspace.example');
    expect(endpoint('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
});

test('concurrent operations wait for their own reply and ignore interleaved changes', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) {
                return;
            }
            return new Response(null, { status: 400 });
        },
        websocket: {
            message(ws, raw) {
                if (raw.toString().includes('stat')) {
                    ws.send('{"changed":"new.txt","deleted":false}');
                    ws.send('{"directory":false,"ctime":12,"mtime":13,"size":8}');
                } else {
                    ws.send('{"data":"ZmlsZQ==","revision":"r1"}');
                }
            }
        }
    });
    const socket = new Connection(server.url.origin, () => {});
    const changes: string[] = [];
    socket.onChange = (path) => changes.push(path);
    try {
        const [stat, bytes] = await Promise.all([
            socket.send({ op: 'stat', path: 'note' }),
            socket.send({ op: 'bytes', path: 'note' })
        ]);
        expect(stat).toMatchObject({ size: 8 });
        expect(bytes).toMatchObject({ data: 'ZmlsZQ==' });
        expect(changes).toEqual(['new.txt']);
    } finally {
        socket.close();
        await server.stop(true);
    }
});

test('rejects malformed discovery and file replies, then recovers on the same connection', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) {
                return;
            }
            return Response.json([{ name: 9, status: 'idle' }]);
        },
        websocket: {
            message(ws, raw) {
                ws.send(raw.toString().includes('read') ? '{"text":false}' : '{"entries":[]}');
            }
        }
    });
    const url = server.url.origin;
    const socket = new Connection(url, () => {});
    try {
        await expect(discover(url, 'test')).rejects.toThrow('Invalid workspace response');
        await expect(socket.send({ op: 'read', path: 'test' })).rejects.toThrow('Unexpected server response');
        expect(await socket.send({ op: 'list', path: '' })).toEqual({ entries: [] });
    } finally {
        socket.close();
        await server.stop(true);
    }
});
