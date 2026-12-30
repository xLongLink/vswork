import { Connection, discover, endpoint } from './connection';
import type { Entry } from './protocol';

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const address = get<HTMLInputElement>('#address');
const token = get<HTMLInputElement>('#token');
const editor = get<HTMLTextAreaElement>('textarea');
const save = get<HTMLButtonElement>('#save');
const form = get<HTMLFormElement>('form');
const projects = get('#projects');
const workspace = get('#workspace');
const status = get('#status');
const disconnect = get('#disconnect');
const alert = get('#error');
const lines = get('pre');
let connection: Connection | undefined;
let current: { path: string; text: string; revision: string; crlf: boolean } | undefined;
let busy = false;
let project = '';

function show(panel: HTMLElement) {
    for (const element of [form, projects, workspace]) {
        element.hidden = element !== panel;
    }
    disconnect.hidden = panel === form;
    status.textContent = panel === form ? 'Disconnected' : 'Connected';
    status.classList.toggle('online', panel !== form);
}

function dirty() {
    return current && current.text !== editor.value;
}

function refresh() {
    save.disabled = busy || !dirty() || !connection;
    get('#filename').textContent = current ? current.path + (dirty() ? ' •' : '') : 'Choose a file';
    const count = current ? editor.value.split('\n').length : 0;
    if (lines.dataset.count !== String(count)) {
        lines.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
        lines.dataset.count = String(count);
    }
    lines.scrollTop = editor.scrollTop;
    position();
}

function position() {
    const before = editor.value.slice(0, editor.selectionStart);
    get('#position').textContent = current
        ? `Ln ${before.split('\n').length}, Col ${before.length - before.lastIndexOf('\n')}` : '';
}

async function run(action: () => Promise<void>) {
    if (busy) { return; }
    busy = true;
    alert.hidden = true;
    save.disabled = true;
    try {
        await action();
    } catch (error) {
        alert.textContent = error instanceof Error ? error.message : 'Request failed.';
        alert.hidden = false;
    } finally {
        busy = false;
        refresh();
    }
}

function discard() {
    return !dirty() || confirm('Discard unsaved changes?');
}

function leave() {
    connection?.close();
    connection = undefined;
    current = undefined;
    editor.value = '';
    editor.disabled = true;
    project = '';
    disconnect.textContent = 'Disconnect';
    show(form);
}

function tree(parent: HTMLElement, entries: Entry[], prefix = '', depth = 0) {
    parent.replaceChildren();
    for (const entry of entries) {
        const path = prefix + entry.name;
        const button = document.createElement('button');
        button.textContent = entry.name;
        button.style.paddingLeft = `${12 + depth * 16}px`;
        parent.append(button);
        if (entry.directory) {
            const children = document.createElement('div');
            parent.append(children);
            button.className = 'folder';
            button.ariaExpanded = 'false';
            button.onclick = () => run(async () => {
                if (button.ariaExpanded === 'true') {
                    children.replaceChildren();
                    button.ariaExpanded = 'false';
                } else {
                    const reply = await connection?.send({ op: 'list', path });
                    if (reply && 'entries' in reply) {
                        tree(children, reply.entries, path + '/', depth + 1);
                        button.ariaExpanded = 'true';
                    }
                }
            });
        } else {
            button.classList.toggle('active', current?.path === path);
            button.onclick = () => run(async () => {
                if (!connection || !discard()) { return; }
                editor.readOnly = true;
                try {
                    const reply = await connection.send({ op: 'read', path });
                    if ('text' in reply) {
                        editor.disabled = false;
                        editor.value = reply.text;
                        current = { path, revision: reply.revision, text: editor.value, crlf: reply.text.includes('\r\n') };
                        document.querySelector('nav .active')?.classList.remove('active');
                        button.classList.add('active');
                        editor.focus();
                    }
                } finally {
                    editor.readOnly = false;
                }
            });
        }
    }
}

async function open(name: string) {
    const session = new Connection(endpoint(address.value), () => {
        if (session === connection) {
            connection = undefined;
            status.classList.remove('online');
            status.textContent = 'Disconnected';
            disconnect.textContent = 'Reconnect';
            save.disabled = true;
        }
    });
    try {
        const reply = await session.send({ workspace: name, token: token.value });
        if (!('entries' in reply)) { throw new Error('Cannot open workspace.'); }
        connection = session;
        project = name;
        tree(get('nav'), reply.entries);
        get('#switch').textContent = name;
        disconnect.textContent = 'Disconnect';
        show(workspace);
    } catch (error) {
        session.close();
        throw error;
    }
}

async function list() {
    const choices = get('#choices');
    const items = await discover(endpoint(address.value), token.value);
    choices.replaceChildren();
    for (const item of items) {
        const button = document.createElement('button');
        button.textContent = item.name;
        const state = document.createElement('span');
        state.textContent = item.status;
        button.append(state);
        button.onclick = () => run(() => open(item.name));
        choices.append(button);
    }
    show(projects);
}

form.onsubmit = event => {
    event.preventDefault();
    void run(list);
};
disconnect.onclick = () => run(async () => {
    if (project && !connection) {
        await open(project);
    } else if (discard()) {
        leave();
        token.value = '';
    }
});
get('#switch').onclick = () => run(async () => {
    if (discard()) {
        leave();
        await list();
    }
});
save.onclick = () => run(async () => {
    if (!current || !connection || !dirty()) { return; }
    const text = editor.value;
    const reply = await connection.send({
        op: 'save', path: current.path, revision: current.revision,
        text: current.crlf ? text.replaceAll('\n', '\r\n') : text
    });
    if ('revision' in reply) {
        current.revision = reply.revision;
        current.text = text;
    }
});
editor.oninput = refresh;
editor.onscroll = () => { lines.scrollTop = editor.scrollTop; };
document.addEventListener('selectionchange', position);
document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 's' && current) {
        event.preventDefault();
        save.click();
    }
});
window.onbeforeunload = event => {
    if (dirty()) { event.preventDefault(); }
};
