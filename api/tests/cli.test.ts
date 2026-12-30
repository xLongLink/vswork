import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('CLI serves isolated agent sessions, restores chat across restarts and probes health', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vswork-cli-'));
    const root = join(dir, 'repo');
    mkdirSync(root);
    const cli = [process.execPath, join(import.meta.dir, '../src/server.ts')];
    const headers = { Authorization: 'Bearer test' };
    const env = { PATH: `${dir}:${Bun.env.PATH}`, XDG_STATE_HOME: dir, VSWORK_TOKEN: 'test' };
    const id = crypto.randomUUID();
    let server: Bun.Subprocess | undefined;
    async function start() {
        const child = Bun.spawn([...cli, 'serve', root, '--port', '0', '--opencode'], { env, stdout: 'pipe' });
        server = child;
        const output = await child.stdout.getReader().read();
        return new URL(new TextDecoder().decode(output.value).trim().split(' ').at(-1)!);
    }
    try {
        await Bun.$`git init -q ${root}`.quiet();
        await Bun.$`git -C ${root} -c user.name=Test -c user.email=test@example.org commit --allow-empty -qm initial`.quiet();
        const command = join(dir, 'opencode');
        writeFileSync(command, `#!/bin/sh
set -eu
test -z "\${VSWORK_TOKEN:-}"
test "$5" = --session
echo "$6" >> sessions
cat >> prompts
echo '{"type":"text","part":{"text":"done"}}'
`);
        chmodSync(command, 0o700);
        const url = await start();
        const health = Bun.spawn([...cli, 'health', '-p', url.port], { stdout: 'pipe' });
        expect(await new Response(health.stdout).json()).toEqual({ status: 'ok' });
        const ask = (url: URL, revision: number) => fetch(new URL('v1/chats', url), {
            method: 'POST', headers, body: JSON.stringify({ id, revision, action: 'agent', text: '--help' })
        });
        expect(await (await ask(url, 0)).json()).toMatchObject({ messages: ['--help', { answer: 'done' }] });
        server!.kill();
        await server!.exited;
        const next = await start();
        expect(await (await ask(next, 2)).json()).toMatchObject({
            messages: ['--help', { answer: 'done' }, '--help', { answer: 'done' }]
        });
        const trees = (await Bun.$`git -C ${root} worktree list --porcelain`.text()).split('\n').filter(l => l.startsWith('worktree '));
        expect(trees).toHaveLength(2);
        const cwd = trees[1].slice(9);
        expect(readFileSync(join(cwd, 'prompts'), 'utf8')).toBe('--help--help');
        const sessions = readFileSync(join(cwd, 'sessions'), 'utf8').trim().split('\n');
        expect(sessions).toEqual([expect.stringMatching(/^ses_/), sessions[0]]);
        expect(await Bun.$`git -C ${root} status --porcelain`.text()).toBe('');
    } finally {
        server?.kill();
        await server?.exited;
        rmSync(dir, { recursive: true, force: true });
    }
});
