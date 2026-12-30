import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const token = crypto.randomUUID();
const sockets: WebSocket[] = [];
let dir: string;
let url: string;
let server: Bun.Subprocess;

async function start(lifecycle = 'persistent') {
    dir = mkdtempSync(join(import.meta.dir, 'fixture-'));
    mkdirSync(join(dir, 'project'));
    writeFileSync(join(dir, 'project/note.txt'), 'original');
    const child = Bun.spawn([process.execPath, join(import.meta.dir, '../src/server.ts'), join(dir, 'project')], {
        env: { PORT: '0', VSWORK_TOKEN: token, IDLE_MS: '300', LIFECYCLE: lifecycle },
        stdout: 'pipe'
    });
    server = child;
    const { value } = await child.stdout.getReader().read();
    url = new TextDecoder().decode(value).trim().split(' ').at(-1)!;
}

afterEach(async () => {
    for (const socket of sockets.splice(0)) { socket.close(); }
    server.kill();
    await server.exited;
    rmSync(dir, { recursive: true, force: true });
});

async function connect() {
    const ws = new WebSocket(url.replace('http:', 'ws:') + 'v1/workspace');
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = reject;
    });
    return ws;
}

function send(ws: WebSocket, data: object) {
    return new Promise<unknown>((resolve, reject) => {
        ws.onmessage = event => resolve(JSON.parse(event.data));
        ws.onclose = () => reject(new Error('closed'));
        ws.send(JSON.stringify(data));
    });
}

async function open() {
    const ws = await connect();
    expect(await send(ws, { token, workspace: 'project' })).toEqual({
        entries: [{ name: 'note.txt', directory: false }]
    });
    return ws;
}

async function state() {
    const response = await fetch(url + 'v1/workspaces', { headers: { Authorization: `Bearer ${token}` } });
    return response.json();
}

test('discovery and opening require credentials and an allowed origin', async () => {
    await start();
    expect((await fetch(url + 'v1/workspaces')).status).toBe(401);
    expect((await fetch(url + 'v1/workspaces', {
        headers: { Origin: 'https://untrusted.example', Authorization: `Bearer ${token}` }
    })).status).toBe(403);
    await expect(send(await connect(), { token: 'wrong', workspace: 'project' })).rejects.toThrow('closed');
    await expect(send(await connect(), { token, workspace: 'unknown' })).rejects.toThrow('closed');
    expect(await state()).toEqual([{ name: 'project', status: 'stopped' }]);
});

test('two clients share updates, reject stale saves and reopen after worker expiry', async () => {
    await start();
    const first = await open();
    const second = await open();
    const read = { op: 'read', path: 'note.txt' };
    const original = await send(first, read);
    expect(original).toMatchObject({ text: 'original' });
    if (!original || typeof original !== 'object' || !('revision' in original)) { throw new Error('Missing revision'); }
    const save = { op: 'save', path: read.path, text: 'new text', revision: original.revision };
    expect(await send(first, save)).toMatchObject({ text: 'new text' });
    expect(await send(second, { ...save, text: 'stale' })).toHaveProperty('error');
    expect(readFileSync(join(dir, 'project/note.txt'), 'utf8')).toBe('new text');
    first.close();
    await Bun.sleep(400);
    expect(await state()).toEqual([{ name: 'project', status: 'running' }]);
    expect(await send(second, read)).toMatchObject({ text: 'new text' });
    second.close();
    await Bun.sleep(40);
    expect(await state()).toEqual([{ name: 'project', status: 'idle' }]);
    await Bun.sleep(400);
    expect(await state()).toEqual([{ name: 'project', status: 'stopped' }]);
    expect(await send(await open(), read)).toMatchObject({ text: 'new text' });
});

test('rejects traversal, symbolic links, binary and oversized files', async () => {
    await start();
    const ws = await open();
    writeFileSync(join(dir, 'private'), 'outside');
    symlinkSync(dir, join(dir, 'project/link'), 'junction');
    writeFileSync(join(dir, 'project/binary'), Buffer.from([0xff]));
    writeFileSync(join(dir, 'project/large'), 'a'.repeat(1048577));
    for (const path of ['../private', 'link/private', 'binary', 'large']) {
        expect(await send(ws, { op: 'read', path })).toHaveProperty('error');
    }
});

test('managed API cancels shutdown on reconnect and exits after the final disconnect', async () => {
    await start('managed');
    (await open()).close();
    await Bun.sleep(80);
    const ws = await open();
    await Bun.sleep(400);
    expect((await fetch(url + 'v1/health')).ok).toBe(true);
    ws.close();
    expect(await server.exited).toBe(0);
});
