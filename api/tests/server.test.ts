import { afterEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const token = crypto.randomUUID();
const sockets: WebSocket[] = [];
let dir: string;
let url: string;
let server: Bun.Subprocess;

async function start(lifecycle = 'persistent', terminal = false, gridcraft?: string) {
    dir = mkdtempSync(join(import.meta.dir, 'fixture-'));
    mkdirSync(join(dir, 'project'));
    writeFileSync(join(dir, 'project/note.txt'), 'original');
    const child = Bun.spawn([process.execPath, join(import.meta.dir, '../src/server.ts'), join(dir, 'project')], {
        env: {
            PATH: Bun.env.PATH,
            TMPDIR: dir,
            PORT: '0',
            VSWORK_TOKEN: token,
            VSWORK_GRIDCRAFT: gridcraft,
            IDLE_MS: '300',
            LIFECYCLE: lifecycle,
            VSWORK_TERMINAL: terminal ? '1' : '0'
        },
        stdout: 'pipe'
    });
    server = child;
    const { value } = await child.stdout.getReader().read();
    url = new TextDecoder().decode(value).trim().split(' ').at(-1)!;
}

afterEach(async () => {
    for (const socket of sockets.splice(0)) {
        socket.close();
    }
    server.kill();
    await server.exited;
    rmSync(dir, { recursive: true, force: true });
});

async function connect(channel = 'workspace') {
    const ws = new WebSocket(url.replace('http:', 'ws:') + 'v1/' + channel);
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = reject;
    });
    return ws;
}

function send(ws: WebSocket, data: object) {
    return new Promise<unknown>((resolve, reject) => {
        ws.onmessage = (event) => {
            const value: unknown = JSON.parse(String(event.data));
            if (value && typeof value === 'object' && !('changed' in value)) {
                resolve(value);
            }
        };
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
    const result: unknown = await response.json();
    return result;
}

test('spreadsheet import converts an isolated copy without altering the original', async () => {
    const engine = join(import.meta.dir, 'gridcraft-fixture.sh');
    await start('persistent', false, engine);
    const ws = await open();
    const csv = 'Item,Price\nTea,17\n';
    writeFileSync(join(dir, 'project/data.csv'), csv);
    expect(await send(ws, { op: 'importSpreadsheet', path: 'data.csv' })).toEqual({
        revision: Bun.SHA256.hash(csv, 'hex'),
        data: Buffer.from('converted').toString('base64')
    });
    expect(readFileSync(join(dir, 'project/data.csv'), 'utf8')).toBe(csv);
    expect(await send(ws, { op: 'importSpreadsheet', path: 'note.txt' })).toHaveProperty('error');
});

test('discovery and opening require credentials and an allowed origin', async () => {
    await start();
    expect((await fetch(url + 'v1/workspaces')).status).toBe(401);
    expect(
        (
            await fetch(url + 'v1/workspaces', {
                headers: { Origin: 'https://untrusted.example', Authorization: `Bearer ${token}` }
            })
        ).status
    ).toBe(403);
    await expect(send(await connect(), { token: 'wrong', workspace: 'project' })).rejects.toThrow('closed');
    await expect(send(await connect(), { token, workspace: 'unknown' })).rejects.toThrow('closed');
    await expect(connect('terminal')).rejects.toBeDefined();
    expect(await state()).toEqual([{ name: 'project', status: 'stopped' }]);
});

test('binary file operations preserve bytes and never replace a conflicting destination', async () => {
    await start();
    const ws = await open();
    const path = 'docs/book.xlsx';
    const data = 'AAH+/w==';
    expect(await send(ws, { op: 'mkdir', path: 'docs' })).toEqual({ ok: true });
    const create = { op: 'write', path, data, revision: null };
    expect(await send(ws, create)).toHaveProperty('revision');
    expect(await send(ws, { ...create, data: '' })).toHaveProperty('error');
    expect(await send(ws, { op: 'bytes', path })).toMatchObject({ data });
    expect(await send(ws, { op: 'stat', path })).toMatchObject({ directory: false, size: 4 });
    expect(await send(ws, { op: 'rename', path, to: 'note.txt' })).toHaveProperty('error');
    expect(await send(ws, { op: 'rename', path, to: 'book.xlsx' })).toEqual({ ok: true });
    expect(readFileSync(join(dir, 'project/book.xlsx'))).toEqual(Buffer.from([0, 1, 254, 255]));
    expect(await send(ws, { op: 'delete', path: '' })).toHaveProperty('error');
    expect(await send(ws, { op: 'delete', path: 'book.xlsx' })).toEqual({ ok: true });
    expect(await send(ws, { op: 'stat', path: 'book.xlsx' })).toMatchObject({ code: 'ENOENT' });
});

test('watch notifications reach another client without a request', async () => {
    await start();
    const ws = await open();
    const notice = new Promise<unknown>((resolve) => {
        ws.onmessage = (event: MessageEvent<string>) => resolve(JSON.parse(event.data));
    });
    writeFileSync(join(dir, 'project/new.txt'), 'changed');
    expect(await notice).toMatchObject({ changed: 'new.txt', deleted: false });
});

test.skipIf(process.platform === 'win32')(
    'stages and unstages a literal path without changing file contents',
    async () => {
        await start('persistent', true);
        const ws = await open();
        const cwd = join(dir, 'project');
        const git = (...args: string[]) => Bun.spawnSync(['git', ...args], { cwd }).stdout.toString();
        git('init', '-q');
        const path = '[notes] file.txt';
        writeFileSync(join(cwd, path), 'draft');
        const status = await send(ws, { op: 'stage', path });
        if (!status || typeof status !== 'object' || !('changes' in status)) {
            throw new Error('No status');
        }
        expect(status.changes).toContainEqual({ path, index: 'A', working: ' ' });
        expect(git('ls-files')).toBe(path + '\n');
        expect(await send(ws, { op: 'unstage', path })).toHaveProperty('changes');
        expect(git('ls-files')).toBe('');
        expect(readFileSync(join(cwd, path), 'utf8')).toBe('draft');
    }
);

test('search respects workspace boundaries and returns editor columns for Unicode', async () => {
    await start();
    const ws = await open();
    writeFileSync(join(dir, 'project/note.txt'), 'one\n🏡 house\n');
    const search = { op: 'search', path: '', pattern: 'house' };
    expect(await send(ws, search)).toMatchObject({ hits: [{ path: 'note.txt', line: 1, start: 3, end: 8 }] });
    expect(await send(ws, { ...search, path: '..' })).toHaveProperty('error');
});

test.skipIf(process.platform === 'win32')(
    'terminal requires authentication and starts inside the selected project',
    async () => {
        await start('persistent', true);
        await expect(send(await connect('terminal'), { token: 'wrong', workspace: 'project' })).rejects.toThrow(
            'closed'
        );
        const ws = await connect('terminal');
        ws.binaryType = 'arraybuffer';
        const output = new Promise<void>((resolve) => {
            let text = '';
            ws.onmessage = (event) => {
                if (event.data instanceof ArrayBuffer) {
                    text += new TextDecoder().decode(event.data);
                }
                if (text.includes(join(dir, 'project'))) {
                    resolve();
                }
            };
        });
        ws.send(JSON.stringify({ token, workspace: 'project' }));
        ws.send(JSON.stringify({ columns: 120, rows: 24 }));
        ws.send(JSON.stringify({ input: 'pwd\r' }));
        await output;
        expect(await state()).toMatchObject([{ status: 'running', terminal: true }]);
    }
);

test.skipIf(process.platform === 'win32')(
    'task arguments stay separate and the process exit code reaches the client',
    async () => {
        await start('persistent', true);
        const ws = await connect('terminal');
        ws.binaryType = 'arraybuffer';
        let output = '';
        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                output += new TextDecoder().decode(event.data);
            }
        };
        const exit = new Promise<string>((resolve) => {
            ws.onclose = (event) => resolve(event.reason);
        });
        ws.send(
            JSON.stringify({
                token,
                workspace: 'project',
                command: ['/bin/sh', '-c', 'printf "%s" "$1"; exit 7', 'task', 'one $two']
            })
        );
        expect(await exit).toBe('7');
        expect(output).toBe('one $two');
    }
);

test('two clients share updates, reject stale saves and reopen after worker expiry', async () => {
    await start();
    const first = await open();
    const second = await open();
    const read = { op: 'read', path: 'note.txt' };
    const original = await send(first, read);
    expect(original).toMatchObject({ text: 'original' });
    if (!original || typeof original !== 'object' || !('revision' in original)) {
        throw new Error('Missing revision');
    }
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

test('desktop launches reuse a workspace and the supervisor ends with its owner', async () => {
    dir = mkdtempSync(join(import.meta.dir, 'fixture-'));
    const project = join(dir, 'project');
    const other = join(dir, 'other');
    mkdirSync(project);
    mkdirSync(other);
    const child = Bun.spawn([process.execPath, join(import.meta.dir, '../src/server.ts')], {
        env: { PORT: '0', LIFECYCLE: 'managed', VSWORK_DESKTOP: '1', VSWORK_TOKEN: token },
        stdin: 'pipe',
        stdout: 'pipe'
    });
    server = child;
    const reader = child.stdout.getReader();
    async function register(path: string) {
        await child.stdin.write(JSON.stringify(path) + '\n');
        await child.stdin.flush();
        const result: unknown = JSON.parse(new TextDecoder().decode((await reader.read()).value));
        if (!result || typeof result !== 'object' || !('origin' in result) || typeof result.origin !== 'string') {
            throw new Error('No API address');
        }
        return { ...result, origin: result.origin };
    }
    const first = await register(project);
    url = first.origin + '/';
    expect(await register(project)).toEqual(first);
    expect(await register(other)).toMatchObject({ workspace: 'other', origin: first.origin });
    expect(await state()).toEqual([
        { name: 'project', status: 'stopped' },
        { name: 'other', status: 'stopped' }
    ]);
    await child.stdin.end();
    expect(await child.exited).toBe(0);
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
