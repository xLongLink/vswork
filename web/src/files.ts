import { Connection, WorkspaceError } from './connection';
import type { Entry, GitRequest, Operation } from './protocol';

export interface Resource {
    authority: string;
    path: string;
    with(change: { path: string }): Resource;
}

interface Change {
    resource: Resource;
    type: number;
}
export interface Engine {
    URI: { from(parts: { scheme: string; authority: string; path: string }): Resource };
    Emitter: new <T>() => { event: unknown; fire(value: T): void };
    Event: { None: unknown };
    files: {
        capabilities: number;
        file: number;
        directory: number;
        added: number;
        updated: number;
        deleted: number;
        errors: Record<string, string>;
        createError(message: string, code: string): Error;
    };
    create(container: HTMLElement, options: object): void;
    window: {
        showInformationMessage(text: string, ...choices: string[]): Promise<string | undefined>;
        createTerminal(options: { name: string; pty: object }): Promise<void>;
    };
}

export function workspaceFiles(engine: Engine, root: Resource, session: () => Connection) {
    const { files } = engine;
    const changes = new engine.Emitter<Change[]>();
    const revisions = new Map<string, string>();
    const known = new Set<string>();
    const directories = new Set<string>();
    const prefix = root.path + '/';
    const errors: Record<string, string> = {
        ENOENT: 'FileNotFound',
        EEXIST: 'FileExists',
        ENOTDIR: 'FileNotADirectory',
        EACCES: 'NoPermissions',
        EPERM: 'NoPermissions',
        EFBIG: 'FileTooLarge'
    };

    function relative(uri: Resource) {
        if (uri.authority === root.authority) {
            if (uri.path === root.path) {
                return '';
            }
            if (uri.path.startsWith(prefix)) {
                return uri.path.slice(prefix.length);
            }
        }
        throw files.createError('Outside this workspace.', files.errors.FileNotFound);
    }

    async function request(message: Operation) {
        try {
            return await session().send(message);
        } catch (error) {
            if (error instanceof WorkspaceError && error.code && errors[error.code]) {
                throw files.createError(error.message, files.errors[errors[error.code]]);
            }
            throw error;
        }
    }

    const provider = {
        capabilities: files.capabilities,
        onDidChangeCapabilities: engine.Event.None,
        onDidChangeFile: changes.event,
        watch() {
            return { dispose() {} };
        },
        async git(action: 'status' | 'stage' | 'unstage' | GitRequest['action'], uri = root, value?: string) {
            const path = relative(uri);
            const reply = await session().send(
                action === 'status' || action === 'stage' || action === 'unstage'
                    ? { op: action, path }
                    : { op: 'git', action, path, value }
            );
            if (!('changes' in reply)) {
                throw new Error('Missing repository status.');
            }
            return reply;
        },
        async find(
            uri: Resource,
            content:
                { pattern: string; isRegExp?: boolean; isWordMatch?: boolean; isCaseSensitive?: boolean } | undefined,
            ignore: boolean
        ) {
            const reply = await request({
                op: 'search',
                path: relative(uri),
                pattern: content?.pattern,
                regex: content?.isRegExp,
                sensitive: content?.isCaseSensitive,
                word: content?.isWordMatch,
                ignore
            });
            if (!('hits' in reply)) {
                throw new Error('Missing search results.');
            }
            return reply;
        },
        async stat(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'stat', path });
            if (!('directory' in reply)) {
                throw new Error('Missing file metadata.');
            }
            known.add(path);
            return { ...reply, type: reply.directory ? files.directory : files.file };
        },
        async readdir(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'list', path });
            if (!('entries' in reply)) {
                throw new Error('Missing directory entries.');
            }
            directories.add(path);
            return reply.entries.map((entry) => {
                known.add(path ? `${path}/${entry.name}` : entry.name);
                return [entry.name, entry.directory ? files.directory : files.file];
            });
        },
        async importSpreadsheet(this: void, uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'importSpreadsheet', path });
            if (!('data' in reply) || !reply.data || reply.revision !== revisions.get(path)) {
                throw new Error('Spreadsheet changed during import. Reopen the file.');
            }
            return Uint8Array.fromBase64(reply.data);
        },
        async readFile(uri: Resource) {
            const path = relative(uri);
            const reply = await request({ op: 'bytes', path });
            if (!('data' in reply) || reply.data === undefined) {
                throw new Error('Missing file contents.');
            }
            revisions.set(path, reply.revision);
            known.add(path);
            return Uint8Array.fromBase64(reply.data);
        },
        async writeFile(uri: Resource, content: Uint8Array, options: { create: boolean; overwrite: boolean }) {
            const path = relative(uri);
            let revision = options.overwrite ? revisions.get(path) : undefined;
            if (!revision && options.overwrite) {
                try {
                    const reply = await session().send({ op: 'bytes', path });
                    if ('revision' in reply) {
                        revision = reply.revision;
                    }
                } catch (error) {
                    if (!options.create || !(error instanceof WorkspaceError && error.code === 'ENOENT')) {
                        throw error;
                    }
                }
            }
            if (!revision && !options.create) {
                throw files.createError('File missing.', files.errors.FileNotFound);
            }
            const reply = await request({ op: 'write', path, revision: revision ?? null, data: content.toBase64() });
            if (!('revision' in reply)) {
                throw new Error('Missing save confirmation.');
            }
            revisions.set(path, reply.revision);
        },
        async mkdir(uri: Resource) {
            await request({ op: 'mkdir', path: relative(uri) });
        },
        async delete(uri: Resource) {
            const path = relative(uri);
            await request({ op: 'delete', path });
            revisions.delete(path);
        },
        async rename(from: Resource, to: Resource) {
            const path = relative(from);
            const target = relative(to);
            await request({ op: 'rename', path, to: target });
            revisions.delete(path);
            revisions.delete(target);
        }
    };
    function onChange(path: string, deleted: boolean) {
        const type = deleted ? files.deleted : known.has(path) ? files.updated : files.added;
        if (deleted) {
            known.delete(path);
            directories.delete(path);
        } else {
            known.add(path);
        }
        changes.fire([{ resource: root.with({ path: prefix + path }), type }]);
    }
    async function refresh(socket: Connection, rootEntries: Entry[]) {
        // Listing a directory also restores its server-side watcher.
        const parentOf = (path: string) => path.substring(0, path.lastIndexOf('/'));
        const parents = new Set(['', ...directories]);
        for (const path of revisions.keys()) parents.add(parentOf(path));
        const current = new Set<string>();
        for (const parent of parents) {
            let entries = rootEntries;
            if (parent) {
                try {
                    const reply = await socket.send({ op: 'list', path: parent });
                    if (!('entries' in reply)) throw new Error('Missing directory entries.');
                    entries = reply.entries;
                } catch (error) {
                    if (!(error instanceof WorkspaceError && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) {
                        throw error;
                    }
                    directories.delete(parent);
                    entries = [];
                }
            }
            for (const entry of entries) {
                current.add(parent ? `${parent}/${entry.name}` : entry.name);
            }
        }
        const pending: Change[] = [];
        for (const path of known) {
            if (path && parents.has(parentOf(path)) && !current.has(path)) {
                known.delete(path);
                pending.push({ resource: root.with({ path: prefix + path }), type: files.deleted });
            }
        }
        for (const path of current) {
            if (!known.has(path) || revisions.has(path)) {
                const type = known.has(path) ? files.updated : files.added;
                pending.push({ resource: root.with({ path: prefix + path }), type });
                known.add(path);
            }
        }
        return () => {
            if (pending.length) changes.fire(pending);
        };
    }
    return { provider, onChange, refresh };
}
