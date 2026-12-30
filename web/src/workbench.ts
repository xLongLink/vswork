import { Connection } from './connection';
import { type Engine, type Resource, workspaceFiles } from './files';
import type { Workspace } from './protocol';
import { workspaceTerminals } from './terminal';

export type Project =
    | { handle: FileSystemDirectoryHandle; path: string }
    | { name: string; handle: File[]; snapshot: string }
    | { origin: string; secret: string; workspace: Workspace };
export interface Session {
    project: Project;
    projects(): void;
    close(): void;
    connected(value: boolean): void;
}

export const configurationDefaults = {
    'window.autoDetectColorScheme': true,
    'workbench.startupEditor': 'none',
    'terminal.integrated.enablePersistentSessions': false
};
export async function loadEngine(): Promise<Engine> {
    const out = new URL('./out/', location.href).href;
    Object.assign(globalThis, { _VSCODE_FILE_ROOT: out });
    await import(out + 'nls.messages.js');
    const mod: unknown = await import(out + 'vs/workbench/workbench.web.main.internal.js');
    if (
        !mod ||
        typeof mod !== 'object' ||
        !('files' in mod) ||
        !('create' in mod) ||
        typeof mod.create !== 'function'
    ) {
        throw new Error('Rebuild the VSWork browser runtime for API support.');
    }
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = out + 'vs/workbench/workbench.web.main.internal.css';
    await new Promise<void>((resolve, reject) => {
        style.onload = () => resolve();
        style.onerror = () => reject(new Error('Could not load the workbench stylesheet.'));
        document.head.append(style);
    });
    return mod as Engine;
}

export async function open(session: Session) {
    const engine = await loadEngine();
    const { project } = session;
    if ('handle' in project) {
        const { handle } = project;
        const uri = engine.URI.from({
            scheme: Array.isArray(handle) ? 'snapshot' : 'file',
            authority: 'snapshot' in project ? project.snapshot : '',
            path: 'path' in project ? project.path : '/' + project.name
        });
        start(engine, uri, session, {
            localFolder: handle,
            commands: [{ id: 'vswork.closeProject', label: 'VSWork: Close Project', handler: session.close }]
        });
        return;
    }
    const { origin, secret, workspace } = project;
    const { name } = workspace;
    const credentials = { token: secret, workspace: name };
    let active: Connection | undefined;
    const authority = new URL(origin).host;
    const folderUri = engine.URI.from({ scheme: 'vswork', authority, path: '/' + name });
    const { provider, onChange, refresh } = workspaceFiles(engine, folderUri, () => {
        if (!active) {
            throw new Error('Workspace disconnected.');
        }
        return active;
    });

    let connecting: Promise<void> | undefined;
    let lastRetry = 0;
    let opened = false;
    let closed = false;
    window.addEventListener('pagehide', (event) => {
        if (event.persisted) return;
        closed = true;
        active?.close();
    });
    function reconnect() {
        if (active) {
            return Promise.resolve();
        }
        connecting ??= connect().finally(() => {
            connecting = undefined;
        });
        return connecting;
    }

    async function connect() {
        const socket = new Connection(origin, (event) => {
            if (!closed && active === socket) {
                active = undefined;
                session.connected(false);
                const message = `Workspace disconnected (${event.code}). ${event.reason}`;
                if (event.code === 1006 && Date.now() - lastRetry > 15000) {
                    lastRetry = Date.now();
                    void reconnect().catch(() => offerReconnect(message));
                } else {
                    void offerReconnect(message);
                }
            }
        });
        try {
            const missed = new Map<string, boolean>();
            socket.onChange = (path, deleted) => missed.set(path, deleted);
            const initial = await socket.send(credentials);
            if (!('entries' in initial)) {
                throw new Error('Invalid workspace response.');
            }
            const publish = opened && !closed ? await refresh(socket, initial.entries) : undefined;
            if (closed) {
                socket.close();
                return;
            }
            active = socket;
            socket.onChange = onChange;
            publish?.();
            for (const [path, deleted] of missed) onChange(path, deleted);
            opened = true;
            session.connected(true);
        } catch (error) {
            socket.close();
            throw error;
        }
    }

    async function offerReconnect(message: string) {
        while (!closed && !active && (await engine.window.showInformationMessage(message, 'Reconnect'))) {
            try {
                await reconnect();
            } catch {
                message = 'Unable to reconnect.';
            }
        }
    }

    await reconnect();
    if (closed) return;
    const terminals = workspace.terminal
        ? workspaceTerminals(engine, origin, credentials, !!workspace.sessions, () => active)
        : undefined;
    start(engine, folderUri, session, {
        // Avoid launching an extra default shell while the saved panel is being restored.
        configurationDefaults: terminals?.restoring
            ? { ...configurationDefaults, 'terminal.integrated.hideOnStartup': 'whenEmpty' }
            : configurationDefaults,
        workspaceFileSystem: provider,
        importSpreadsheet: workspace.gridcraft ? provider.importSpreadsheet : undefined,
        workspaceTerminal: terminals?.create,
        workspaceProcesses: terminals?.manager,
        commands: [
            ...(terminals
                ? [
                      {
                          id: 'vswork.gitStatus',
                          label: 'VSWork: Git Status',
                          handler: () =>
                              engine.window.createTerminal({
                                  name: 'Git',
                                  pty: terminals.create({ executable: 'git', args: ['status'] })
                              })
                      }
                  ]
                : []),
            { id: 'vswork.disconnect', label: 'VSWork: Disconnect', handler: session.close },
            { id: 'vswork.reconnect', label: 'VSWork: Reconnect', handler: reconnect },
            {
                id: 'vswork.connect',
                label: 'VSWork: Connect in New Window',
                handler: () => window.open('./', '_blank', 'noopener')
            }
        ]
    });
    void terminals
        ?.restore()
        .catch(() =>
            engine.window.showInformationMessage(
                'Could not restore terminals. Use Terminal: Manage Workspace Processes to reconnect.'
            )
        );
}

function start(engine: Engine, folderUri: Resource, session: Session, options: object) {
    document.querySelector('#project-styles')?.remove();
    document.body.replaceChildren();
    engine.create(document.body, {
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        configurationDefaults,
        showProjects: session.projects,
        ...options
    });
}
