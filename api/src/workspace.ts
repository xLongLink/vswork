import { accessSync, chmodSync, constants, lstatSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type { Operation, Reply } from './protocol';

const limit = 1024 * 1024;
const root = process.argv[2];

function execute(request: Operation): Reply {
    const { path, op } = request;
    let target = root;
    for (const segment of path ? path.split('/') : []) {
        if (!segment || segment === '.' || segment === '..' || /[\\:\0]/.test(segment)) {
            return { error: 'Invalid path.' };
        }
        target = join(target, segment);
        if (lstatSync(target).isSymbolicLink()) {
            return { error: 'Symbolic links are unavailable.' };
        }
    }
    if (op === 'list') {
        const entries = readdirSync(target, { withFileTypes: true })
            .filter(item => item.isFile() || item.isDirectory())
            .map(item => ({ name: item.name, directory: item.isDirectory() }))
            .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
        return { entries };
    }

    const stat = lstatSync(target);
    if (!stat.isFile() || stat.size > limit) {
        return { error: 'Open a UTF-8 text file up to 1 MiB.' };
    }
    const bytes = readFileSync(target);
    const text = bytes.toString('utf8');
    if (text.includes('\0') || !Buffer.from(text).equals(bytes)) {
        return { error: 'This file is not UTF-8 text.' };
    }
    const revision = Bun.SHA256.hash(bytes, 'hex');
    if (op === 'read') {
        return { text, revision };
    }
    if (request.op !== 'save' || request.revision !== revision) {
        return { error: 'File changed on disk. Copy your edits and reopen the file.' };
    }
    if (Buffer.byteLength(request.text) > limit || request.text.includes('\0')) {
        return { error: 'Only UTF-8 text up to 1 MiB can be saved.' };
    }
    if (request.text !== text) {
        accessSync(target, constants.W_OK);
        const temp = join(dirname(target), `.vswork-${crypto.randomUUID()}`);
        try {
            writeFileSync(temp, request.text, { flag: 'wx', mode: 0o600 });
            chmodSync(temp, stat.mode & 0o777);
            renameSync(temp, target);
        } finally {
            rmSync(temp, { force: true });
        }
    }
    return { text: request.text, revision: Bun.SHA256.hash(request.text, 'hex') };
}

process.on('disconnect', () => process.exit());
process.on('message', ({ id, request }: { id: number; request: Operation }) => {
    let reply: Reply;
    try {
        reply = execute(request);
    } catch {
        reply = { error: 'Cannot access this path. Check its location and permissions.' };
    }
    process.send!({ id, reply });
});
