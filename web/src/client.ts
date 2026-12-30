import { Connection, discover, endpoint } from './connection';
import { type Engine, workspaceFiles } from './files';
import type { Workspace } from './protocol';
import { workspaceTerminal } from './terminal';

const address = document.querySelector<HTMLInputElement>('#address')!;
const token = document.querySelector<HTMLInputElement>('#token')!;
const form = document.querySelector('form')!;
const projects = document.querySelector<HTMLElement>('#projects')!;
const status = document.querySelector<HTMLElement>('#status')!;
const disconnect = document.querySelector<HTMLButtonElement>('#disconnect')!;
const alert = document.querySelector<HTMLElement>('#error')!;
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
    token.value = '';
    document.querySelector('style')?.remove();
    document.body.replaceChildren();
    engine.create(document.body, {
        workspaceFileSystem: provider,
        importSpreadsheet: workspace.gridcraft ? provider.importSpreadsheet : undefined,
        workspaceTerminal: workspace.terminal ? workspaceTerminal.bind(null, engine, origin, credentials) : undefined,
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: () => Promise.resolve(false) },
        configurationDefaults: {
            'workbench.startupEditor': 'none',
            'terminal.integrated.enablePersistentSessions': false
        },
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

form.onsubmit = (event) => {
    event.preventDefault();
    void run(async () => {
        const origin = endpoint(address.value);
        const secret = token.value;
        const items = await discover(origin, secret);
        const selected = params.get('workspace');
        const project = selected
            ? items.find((item) => item.name === selected)
            : items.length === 1
              ? items[0]
              : undefined;
        if (local === origin && project) {
            await open(origin, secret, project);
            return;
        }
        const choices = document.querySelector('#choices')!;
        choices.replaceChildren();
        for (const item of items) {
            const button = document.createElement('button');
            button.textContent = item.name;
            const state = document.createElement('span');
            state.textContent = item.status;
            button.append(state);
            button.onclick = () => run(() => open(origin, secret, item));
            choices.append(button);
        }
        form.hidden = true;
        projects.hidden = disconnect.hidden = false;
        status.textContent = origin;
    });
};
disconnect.onclick = () => location.reload();

const params = new URLSearchParams(location.hash.slice(1));
const local = params.get('local');
const secret = params.get('token');
if (local && secret && /^http:\/\/127\.0\.0\.1:\d+$/.test(local)) {
    history.replaceState(null, '', location.pathname);
    address.value = local;
    token.value = secret;
    form.requestSubmit();
}
