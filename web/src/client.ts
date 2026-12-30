import { Connection, discover, endpoint } from './connection';
import { workspaceFiles, type Engine } from './files';
import { workspaceTerminal } from './terminal';
import type { Workspace } from './protocol';

const address = document.querySelector<HTMLInputElement>('#address')!;
const token = document.querySelector<HTMLInputElement>('#token')!;
const form = document.querySelector('form')!;
const projects = document.querySelector<HTMLElement>('#projects')!;
const status = document.querySelector<HTMLElement>('#status')!;
const disconnect = document.querySelector<HTMLButtonElement>('#disconnect')!;
const alert = document.querySelector<HTMLElement>('#error')!;
let busy = false;

async function run(action: () => Promise<void>) {
    if (busy) { return; }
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
    const mod = await import(out + 'vs/workbench/workbench.web.main.internal.js');
    if (!mod.files) { throw new Error('Rebuild the VSWork browser runtime for API support.'); }
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = out + 'vs/workbench/workbench.web.main.internal.css';
    await new Promise<void>((resolve, reject) => {
        style.onload = () => resolve();
        style.onerror = () => reject(new Error('Could not load the workbench stylesheet.'));
        document.head.append(style);
    });
    return mod;
}

async function open(origin: string, secret: string, workspace: Workspace) {
    const { name } = workspace;
    const credentials = { token: secret, workspace: name };
    status.textContent = 'Opening…';
    let active: Connection | undefined;
    const engine = await loadEngine();
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(origin));
    const authority = new Uint8Array(hash).toHex();
    const folderUri = engine.URI.from({ scheme: 'vswork', authority, path: '/' + name });
    const { provider, onChange } = workspaceFiles(engine, folderUri, () => {
        if (!active) { throw new Error('Workspace disconnected.'); }
        return active;
    });

    async function reconnect() {
        const socket = new Connection(origin, event => {
            if (active === socket) {
                active = undefined;
                console.warn('Workspace disconnected', event.code, event.reason);
                void offerReconnect();
            }
        });
        try {
            const initial = await socket.send(credentials);
            if (!('entries' in initial)) { throw new Error('Invalid workspace response.'); }
            socket.onChange = onChange;
            active = socket;
        } catch (error) {
            socket.close();
            throw error;
        }
    }

    async function offerReconnect() {
        const choice = await engine.window.showInformationMessage('Workspace disconnected.', 'Reconnect');
        if (choice) {
            try { await reconnect(); } catch { void offerReconnect(); }
        }
    }

    await reconnect();
    token.value = '';
    document.querySelector('style')?.remove();
    document.body.replaceChildren();
    engine.create(document.body, {
        workspaceFileSystem: provider,
        workspaceTerminal: workspace.terminal ? workspaceTerminal.bind(null, engine, origin, credentials) : undefined,
        workspaceProvider: { workspace: { folderUri }, trusted: false, open: async () => false },
        configurationDefaults: { 'workbench.startupEditor': 'none' },
        commands: [
            ...(workspace.terminal ? [
                { id: 'vswork.gitStatus', label: 'VSWork: Git Status', handler: () => engine.window.createTerminal({
                    name: 'Git', pty: workspaceTerminal(engine, origin, credentials, { executable: 'git', args: ['status'] })
                }) }
            ] : []),
            { id: 'vswork.disconnect', label: 'VSWork: Disconnect', handler: () => location.reload() },
            { id: 'vswork.reconnect', label: 'VSWork: Reconnect', handler: () => active ? undefined : reconnect() },
            { id: 'vswork.connect', label: 'VSWork: Connect in New Window', handler: () => window.open('./', '_blank', 'noopener') }
        ]
    });
}

form.onsubmit = event => {
    event.preventDefault();
    void run(async () => {
        const origin = endpoint(address.value);
        const secret = token.value;
        const items = await discover(origin, secret);
        if (local === origin && items.length === 1) {
            await open(origin, secret, items[0]);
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
