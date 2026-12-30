import { expect, test } from 'bun:test';
import { Connection, discover, endpoint } from '../src/connection';

test('requires encrypted transport outside loopback', () => {
    expect(() => endpoint('http://workspace.example')).toThrow('HTTPS');
    expect(endpoint('https://workspace.example/')).toBe('https://workspace.example');
    expect(endpoint('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
});

test('rejects malformed discovery and file replies, then recovers on the same connection', async () => {
    const server = Bun.serve({
        hostname: '127.0.0.1', port: 0,
        fetch(req, server) {
            if (server.upgrade(req)) { return; }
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
        await expect(discover(url, 'test')).rejects.toThrow('Invalid workspace list');
        await expect(socket.send({ op: 'read', path: 'test' })).rejects.toThrow('Unexpected server response');
        expect(await socket.send({ op: 'list', path: '' })).toEqual({ entries: [] });
    } finally {
        socket.close();
        await server.stop(true);
    }
});
