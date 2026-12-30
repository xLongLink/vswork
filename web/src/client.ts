import { Connection, discover, endpoint } from './connection';
import { type Engine, type Resource, workspaceFiles } from './files';
import type { Workspace } from './protocol';
import { workspaceTerminal } from './terminal';

const address = document.querySelector<HTMLInputElement>('#address')!;
const token = document.querySelector<HTMLInputElement>('#token')!;
const form = document.querySelector('form')!;
const projects = document.querySelector<HTMLElement>('#projects')!;
const status = document.querySelector<HTMLElement>('#status')!;
const disconnect = document.querySelector<HTMLButtonElement>('#disconnect')!;
const alert = document.querySelector<HTMLElement>('#error')!;
const configurationDefaults = {
    'window.autoDetectColorScheme': true,
    'workbench.startupEditor': 'none',
    'terminal.integrated.enablePersistentSessions': false
};
let busy = false;

async function run(action: () => Promise<void>) {
    if (busy) {
        return;
    }
    busy = true;
    alert.hidden = true;
    try {
        await action();
    } catch (error) {
        status.textContent = '';
        if (error instanceof DOMException && error.name === 'AbortError') return;
        alert.textContent = error instanceof Error ? error.message : 'Request failed.';
        alert.hidden = false;
    } finally {
        busy = false;
    }
}

async function loadEngine(): Promise<Engine> {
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

async function open(origin: string, secret: string, workspace: Workspace) {
    const { name } = workspace;
    const credentials = { token: secret, workspace: name };
    status.textContent = 'Opening…';
    let active: Connection | undefined;
    const engine = await loadEngine();
    const authority = new URL(origin).host;
    const folderUri = engine.URI.from({ scheme: 'vswork', authority, path: '/' + name });
    const { provider, onChange } = workspaceFiles(engine, folderUri, () => {
        if (!active) {
            throw new Error('Workspace disconnected.');
        }
        return active;
    });

    let connecting: Promise<void> | undefined;
    let lastRetry = 0;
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
            if (active === socket) {
                active = undefined;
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
            const initial = await socket.send(credentials);
            if (!('entries' in initial)) {
                throw new Error('Invalid workspace response.');
            }
            socket.onChange = onChange;
            active = socket;
        } catch (error) {
            socket.close();
            throw error;
        }
    }

    async function offerReconnect(message: string) {
        const choice = await engine.window.showInformationMessage(message, 'Reconnect');
        if (choice) {
            try {
                await reconnect();
            } catch {
                void offerReconnect('Unable to reconnect.');
            }
        }
    }

    await reconnect();
    start(engine, folderUri, {
        workspaceFileSystem: provider,
        importSpreadsheet: workspace.gridcraft ? provider.importSpreadsheet : undefined,
        workspaceTerminal: workspace.terminal ? workspaceTerminal.bind(null, engine, origin, credentials) : undefined,
        commands: [
            ...(workspace.terminal
                ? [
                      {
                          id: 'vswork.gitStatus',
                          label: 'VSWork: Git Status',
                          handler: () =>
                              engine.window.createTerminal({
                                  name: 'Git',
                                  pty: workspaceTerminal(engine, origin, credentials, {
                                      executable: 'git',
                                      args: ['status']
                                  })
                              })
                      }
                  ]
                : []),
            { id: 'vswork.disconnect', label: 'VSWork: Disconnect', handler: () => location.reload() },
            { id: 'vswork.reconnect', label: 'VSWork: Reconnect', handler: () => (active ? undefined : reconnect()) },
            {
                id: 'vswork.connect',
                label: 'VSWork: Connect in New Window',
                handler: () => window.open('./', '_blank', 'noopener')
            }
        ]
    });
}

function start(engine: Engine, folderUri: Resource, options: object) {
    token.value = '';
    document.querySelector('#project-styles')?.remove();
    document.body.replaceChildren();
    engine.create(document.body, {
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        configurationDefaults,
        ...options
    });
}

const choices = document.querySelector<HTMLElement>('#choices')!;
const folder = document.querySelector<HTMLButtonElement>('#folder')!;
const remote = document.querySelector<HTMLButtonElement>('#remote')!;

function tile(name: string, action: () => Promise<void>, state?: string) {
    const button = document.createElement('button');
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = Array.from(name)[0]?.toUpperCase() ?? '';
    button.append(icon, name);
    if (state) {
        const label = document.createElement('span');
        label.textContent = state;
        button.append(label);
    }
    button.onclick = () => run(action);
    choices.insertBefore(button, folder);
}

async function openFolder(handle: FileSystemDirectoryHandle | File[]) {
    if (Array.isArray(handle)) {
        if (!handle.length) return;
        if (handle.length > 10000 || handle.reduce((total, file) => total + file.size, 0) > 128 * 1024 * 1024) {
            throw new Error('For folders over 128 MiB or 10,000 files, connect to a workspace server.');
        }
    } else if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
        throw new Error('Allow folder access to open this project.');
    }
    status.textContent = 'Opening…';
    const engine = await loadEngine();
    const uri = Array.isArray(handle)
        ? engine.URI.from({ scheme: 'snapshot', authority: '', path: '/' + handle[0].webkitRelativePath.split('/')[0] })
        : engine.URI.from({ scheme: 'file', authority: '', path: '/' + handle.name });
    start(engine, uri, {
        localFolder: handle,
        commands: [
            { id: 'vswork.projects', label: 'VSWork: Projects', handler: () => window.open('./', '_blank', 'noopener') }
        ]
    });
}

if (typeof window.showDirectoryPicker === 'function') {
    folder.onclick = () => run(async () => openFolder(await window.showDirectoryPicker({ mode: 'readwrite' })));
} else {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.webkitdirectory = true;
    picker.onchange = () => run(() => openFolder(Array.from(picker.files ?? [])));
    const mode = document.createElement('span');
    mode.textContent = 'Read-only';
    folder.append(mode);
    folder.onclick = () => picker.click();
}

// Reuse directory permissions remembered by the workbench's HTML file provider.
async function recentFolders() {
    if (
        typeof window.showDirectoryPicker !== 'function' ||
        !(await indexedDB.databases()).some((db) => db.name === 'vscode-web-db')
    )
        return;
    const request = indexedDB.open('vscode-web-db');
    request.onsuccess = () => {
        const db = request.result;
        const store = 'vscode-filehandles-store';
        if (db.objectStoreNames.contains(store)) {
            const handles = db.transaction(store).objectStore(store).getAll();
            handles.onsuccess = () => {
                for (const handle of handles.result as unknown[]) {
                    if (handle instanceof FileSystemDirectoryHandle) {
                        tile(handle.name, () => openFolder(handle), 'Local');
                    }
                }
            };
        }
        db.close();
    };
}

function showConnection(show: boolean) {
    alert.hidden = true;
    form.hidden = !show;
    projects.hidden = show;
    (show ? address : remote).focus();
}
remote.onclick = () => showConnection(true);
document.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => {
    token.value = '';
    showConnection(false);
};
form.onsubmit = (event) => {
    event.preventDefault();
    void run(async () => {
        const origin = endpoint(address.value);
        const secret = token.value;
        const items = await discover(origin, secret);
        token.value = '';
        for (const item of items) {
            tile(item.name, () => open(origin, secret, item), item.status);
        }
        form.hidden = remote.hidden = true;
        projects.hidden = disconnect.hidden = false;
        status.textContent = origin;
        choices.querySelector<HTMLButtonElement>('button:not([hidden])')?.focus();
    });
};
disconnect.onclick = () => location.reload();

// A workbench can only be created once per window. Keep the empty window isolated
// so opening a workspace needs no reload or storage of the API credentials.
if (window.frameElement?.id === 'projects-window') {
    const engine = await loadEngine();
    const view = parent.document.querySelector('main')!;
    const style = parent.document.querySelector('#project-styles')!;
    document.body.replaceChildren();
    document.querySelector('#project-styles')?.remove();
    engine.create(document.body, {
        configurationDefaults,
        workspaceProvider: { trusted: false, open: () => Promise.resolve(false) },
        projectsView: (container: HTMLElement) => {
            const shadow = container.attachShadow({ mode: 'open' });
            shadow.append(style, view);
            view.hidden = false;
        }
    });
} else {
    void recentFolders().catch(() => {});
    const frame = document.createElement('iframe');
    frame.id = 'projects-window';
    frame.title = 'Projects';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
    frame.src = './';
    document.body.append(frame);
}
