import {
    accessSync,
    chmodSync,
    constants,
    type FSWatcher,
    lstatSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmdirSync,
    rmSync,
    unlinkSync,
    watch,
    writeFileSync
} from 'node:fs';
import { dirname, join } from 'node:path';

import { importSpreadsheet } from './artcraft';
import type { FileChange, GitChange, Operation, Reply } from './protocol';
import { search } from './search';

const binaryLimit = 16 * 1024 * 1024;
const textLimit = 1024 * 1024;
export function createWorkspace(root: string, notify: (change: FileChange) => void) {
    const watchers = new Map<string, FSWatcher>();

    function observe(folder: string, path: string) {
        if (watchers.has(folder) || watchers.size >= 512) {
            return;
        }
        try {
            const watcher = watch(folder, (_, name) => {
                if (!name || name.startsWith('.vswork-')) {
                    return;
                }
                const relative = path ? `${path}/${name}` : name;
                try {
                    const info = lstatSync(join(folder, name), { throwIfNoEntry: false });
                    notify({ changed: relative, deleted: !info });
                } catch {
                    // A watched directory may have been moved or unmounted.
                    remove();
                }
            });
            const remove = () => {
                watcher.close();
                watchers.delete(folder);
            };
            watcher.on('error', remove);
            watchers.set(folder, watcher);
        } catch {
            // Some network filesystems do not support watching.
        }
    }

    function resolvePath(path: string) {
        let target = root;
        for (const segment of path ? path.split('/') : []) {
            if (!segment || segment === '.' || segment === '..' || /[\\:\0]/.test(segment)) {
                throw new Error('Invalid path');
            }
            target = join(target, segment);
            if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
                throw new Error('Symbolic link');
            }
        }
        return target;
    }

    function write(target: string, bytes: Buffer, mode: number | undefined) {
        if (mode === undefined) {
            writeFileSync(target, bytes, { flag: 'wx' });
        } else {
            accessSync(target, constants.W_OK);
            const temp = join(dirname(target), `.vswork-${crypto.randomUUID()}`);
            try {
                writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
                chmodSync(temp, mode & 0o777);
                renameSync(temp, target);
            } finally {
                rmSync(temp, { force: true });
            }
        }
        return { revision: Bun.SHA256.hash(bytes, 'hex') };
    }

    async function git(op: 'status' | 'stage' | 'unstage', path: string): Promise<Reply> {
        const meta = lstatSync(join(root, '.git'), { throwIfNoEntry: false });
        if (!meta || !(meta.isDirectory() || meta.isFile())) {
            return { error: 'Open a Git repository root.', code: 'ENOTREPO' };
        }
        const run = async (...args: string[]) => {
            const process = Bun.spawn(
                ['git', '--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args],
                {
                    cwd: root,
                    timeout: 10000,
                    stdin: 'ignore',
                    stdout: 'pipe',
                    stderr: 'ignore',
                    env: { PATH: Bun.env.PATH, TMPDIR: Bun.env.TMPDIR }
                }
            );
            const [code, stdout] = await Promise.all([process.exited, new Response(process.stdout).text()]);
            return { success: code === 0, stdout };
        };
        if (op !== 'status') {
            if (!path || path.split('/').includes('.git')) {
                return { error: 'Select a file.' };
            }
            const result = op === 'stage' ? await run('add', '--', path) : await run('reset', '-q', '--', path);
            if (!result.success) {
                return { error: 'Git could not update the index.' };
            }
        }
        const result = await run('status', '--porcelain=v1', '--no-renames', '--untracked-files=all', '-z');
        if (!result.success) {
            return { error: 'Git status failed.' };
        }
        const changes: GitChange[] = [];
        for (const item of result.stdout.split('\0')) {
            if (item) {
                changes.push({ path: item.slice(3), index: item[0], working: item[1] });
            }
        }
        return { changes };
    }

    function execute(request: Operation): Reply | Promise<Reply> {
        const { path, op } = request;
        const target = resolvePath(path);
        if (op === 'status' || op === 'stage' || op === 'unstage') {
            return git(op, path);
        }
        if (op === 'search') {
            return search(target, request);
        }
        if (!path && op !== 'list' && op !== 'stat') {
            return { error: 'Cannot modify the workspace root.' };
        }
        if (op === 'list') {
            const entries = readdirSync(target, { withFileTypes: true })
                .filter((item) => item.isFile() || item.isDirectory())
                .map((item) => ({ name: item.name, directory: item.isDirectory() }))
                .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
            observe(target, path);
            return { entries };
        }
        if (op === 'mkdir') {
            mkdirSync(target);
            return { ok: true };
        }
        if (op === 'write') {
            const data = Buffer.from(request.data, 'base64');
            if (data.length > binaryLimit || data.toString('base64') !== request.data) {
                return { error: 'Invalid or oversized file.' };
            }
            if (request.revision === null) {
                return write(target, data, undefined);
            }
            const stat = lstatSync(target);
            if (!stat.isFile() || stat.size > binaryLimit) {
                return { error: 'Invalid or oversized file.' };
            }
            if (Bun.SHA256.hash(readFileSync(target), 'hex') !== request.revision) {
                return { error: 'File changed on disk. Compare your edits before saving.', code: 'ESTALE' };
            }
            return write(target, data, stat.mode);
        }
        const stat = lstatSync(target);
        if (op === 'stat') {
            return { directory: stat.isDirectory(), mtime: stat.mtimeMs, ctime: stat.ctimeMs, size: stat.size };
        }
        if (op === 'delete' || op === 'rename') {
            if (op === 'rename') {
                const to = resolvePath(request.to);
                if (lstatSync(to, { throwIfNoEntry: false })) {
                    return { error: 'Destination exists.', code: 'EEXIST' };
                }
                renameSync(target, to);
            } else if (stat.isDirectory()) {
                rmdirSync(target);
            } else {
                unlinkSync(target);
            }
            watchers.get(target)?.close();
            watchers.delete(target);
            return { ok: true };
        }
        const binary = op === 'bytes' || op === 'importSpreadsheet';
        if (!stat.isFile() || stat.size > (binary ? binaryLimit : textLimit)) {
            return { error: 'File exceeds the size limit or is not a regular file.', code: 'EFBIG' };
        }
        const bytes = readFileSync(target);
        const revision = Bun.SHA256.hash(bytes, 'hex');
        if (op === 'importSpreadsheet') {
            return importSpreadsheet(path, bytes, revision, binaryLimit);
        }
        if (op === 'bytes') {
            return { data: bytes.toString('base64'), revision };
        }
        if (op === 'save' && request.revision !== revision) {
            return { error: 'File changed on disk. Compare your edits before saving.', code: 'ESTALE' };
        }
        const text = bytes.toString('utf8');
        if (text.includes('\0') || !Buffer.from(text).equals(bytes)) {
            return { error: 'This file is not UTF-8 text.' };
        }
        if (op === 'save') {
            if (Buffer.byteLength(request.text) > textLimit || request.text.includes('\0')) {
                return { error: 'Only UTF-8 text up to 1 MiB can be saved.' };
            }
            return { text: request.text, ...write(target, Buffer.from(request.text), stat.mode) };
        }
        return { text, revision };
    }

    return {
        closeWatchers() {
            for (const watcher of watchers.values()) watcher.close();
            watchers.clear();
        },
        async handle(request: Operation): Promise<Reply> {
            try {
                return await execute(request);
            } catch (error) {
                const code =
                    error instanceof Error && 'code' in error && typeof error.code === 'string'
                        ? error.code
                        : undefined;
                return { error: 'Cannot access this path. Check its location and permissions.', code };
            }
        }
    };
}
