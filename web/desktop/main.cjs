const { app, BrowserWindow } = require('electron');

const { VSWORK_WEB, VSWORK_ADDRESS, VSWORK_SECRET } = process.env;
delete process.env.VSWORK_SECRET;
app.setName('VSWork');
app.whenReady().then(() => {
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
    url.hash = new URLSearchParams({ local: VSWORK_ADDRESS, token: VSWORK_SECRET }).toString();
    window.loadURL(url.href);
});
app.on('window-all-closed', () => app.quit());
