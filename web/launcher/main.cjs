const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { app, BrowserWindow, dialog } = require('electron');

const { VSWORK_WEB, VSWORK_API, VSWORK_BUN, VSWORK_PATHS } = process.env;
app.setName('VSWork');
app.setPath('userData', require('node:path').join(app.getPath('appData'), 'VSWork Workspace'));
const paths = JSON.parse(VSWORK_PATHS);
if (!app.requestSingleInstanceLock({ paths })) {
    app.quit();
} else {
    const backend = spawn(VSWORK_BUN, [VSWORK_API], {
        env: {
            ...process.env,
            VSWORK_TOKEN: '',
            WEB_ORIGIN: VSWORK_WEB,
            PORT: '0',
            LIFECYCLE: 'managed',
            VSWORK_DESKTOP: '1',
            VSWORK_TERMINAL: '1'
        },
        stdio: ['pipe', 'pipe', 'inherit']
    });
    let pending = 0;
    function open(folders) {
        pending += folders.length;
        for (const path of folders) {
            backend.stdin.write(JSON.stringify(path) + '\n');
        }
    }
    app.on('second-instance', (_event, _args, _cwd, data) => open(data.paths));
    app.on('will-quit', () => backend.stdin.end());
    backend.on('exit', () => app.quit());
    createInterface({ input: backend.stdout }).on('line', (line) => {
        pending--;
        const result = JSON.parse(line);
        if (result.error) {
            dialog.showErrorBox('Cannot open workspace', result.error);
            if (!pending && !BrowserWindow.getAllWindows().length) {
                app.quit();
            }
        } else {
            createWindow(result);
        }
    });
    app.whenReady().then(() => open(paths));
}

function createWindow({ origin, token, workspace }) {
    const window = new BrowserWindow({
        width: 1340,
        height: 880,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    window.webContents.setWindowOpenHandler(({ url }) => ({ action: url === `${VSWORK_WEB}/` ? 'allow' : 'deny' }));
    window.webContents.on('will-navigate', (event, url) => {
        if (new URL(url).origin !== VSWORK_WEB) {
            event.preventDefault();
        }
    });
    const url = new URL(VSWORK_WEB);
    url.hash = new URLSearchParams({ local: origin, token, workspace }).toString();
    window.loadURL(url.href);
}
app.on('window-all-closed', () => app.quit());
