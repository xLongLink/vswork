import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { _electron, expect, test } from '@playwright/test';

import { electronExecutable } from '../../../src/desktop/build/electronVersion.ts';

async function launch(info, restore = false) {
    const root = info.outputPath('profile');
    const alpha = info.outputPath('alpha');
    const bravo = info.outputPath('bravo');
    for (const dir of [alpha, bravo, resolve(root, 'User')]) {
        await mkdir(dir, { recursive: true });
    }
    await writeFile(
        resolve(root, 'User/settings.json'),
        JSON.stringify({
            'security.workspace.trust.enabled': false,
            'git.openRepositoryInParentFolders': 'never',
            'terminal.integrated.confirmOnKill': 'never',
            'workbench.startupEditor': 'none'
        })
    );
    return _electron.launch({
        executablePath: electronExecutable(),
        args: [
            '.',
            ...(restore ? [] : [alpha]),
            `--user-data-dir=${root}`,
            `--shared-data-dir=${info.outputPath('shared')}`,
            `--extensions-dir=${info.outputPath('extensions')}`,
            '--disable-updates',
            '--skip-welcome',
            '--skip-release-notes',
            ...(process.platform === 'linux' ? ['--ozone-platform=headless'] : [])
        ],
        env: { ...process.env, VSCODE_DEV: '1', NODE_ENV: 'development', VSCODE_CLI: '1', XDG_DATA_HOME: root }
    });
}

function projectLauncher(page) {
    return process.platform === 'darwin'
        ? page.getByLabel('Switch Project', { exact: true })
        : page.locator('.titlebar-left .window-appicon');
}

async function openSecond(app, main, bravo) {
    await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
    }, bravo);
    await projectLauncher(main).click();
    await main.locator('.project-grid').getByText('Open Folder').click();
    const child = () =>
        app
            .context()
            .pages()
            .find((page) => page !== main && page.url().includes('/workbench/'));
    await expect.poll(() => !!child()).toBe(true);
    const second = child();
    await expect(second).toHaveTitle(/bravo/);
    return second;
}

test('switching folders preserves live workbenches and closing releases only the selected project', async ({}, info) => {
    const app = await launch(info);
    const bravo = info.outputPath('bravo');
    try {
        const main = await app.firstWindow();
        const switcher = main.getByLabel(/^Switch Project\b/);
        await switcher.waitFor();
        await main.keyboard.press('ControlOrMeta+n');
        await main.locator('.monaco-editor.focused').waitFor();
        await main.keyboard.type('unsaved text');
        if (process.platform !== 'darwin') {
            await main.keyboard.press('Control+Alt+p');
            await expect(main.getByRole('main', { name: 'Projects' })).toBeVisible();
            await main.keyboard.press('Control+Alt+p');
            await expect(main.locator('.monaco-editor.focused')).toBeVisible();
        }
        const second = await openSecond(app, main, bravo);
        const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
        expect(await count()).toBe(1);
        const timeOrigin = await second.evaluate(() => performance.timeOrigin);
        if (process.platform === 'linux') {
            await second.keyboard.press('Control+`');
            await second.locator('.terminal-wrapper .xterm').first().click();
            await second.keyboard.type('echo $$ > terminal-pid');
            await second.keyboard.press('Enter');
            await expect.poll(() => readFile(resolve(bravo, 'terminal-pid'), 'utf8').catch(() => '')).toMatch(/^\d+/);
        }
        const active = () => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getTitle());
        if (process.platform === 'linux') {
            await second.keyboard.press('Control+Alt+p');
        } else {
            await projectLauncher(second).click();
        }
        await expect(second.getByRole('main', { name: 'Projects' })).toBeVisible();
        await expect(second.locator('.part.editor')).toBeHidden();
        await expect(second.locator('.part.sidebar')).toBeHidden();
        await expect(second.locator('.part.panel')).toBeHidden();
        await expect(second.locator('.part.statusbar')).toBeHidden();
        await expect(projectLauncher(second)).toBeVisible();
        await second.keyboard.press('Escape');
        await expect(second.locator('.part.editor')).toBeVisible();
        if (process.platform === 'linux') {
            await expect(second.locator('.terminal-wrapper .xterm').first()).toBeVisible();
        }
        await projectLauncher(second).click();
        await second.locator('.project-tile.running:not(.active)').click();
        await expect.poll(active).toMatch(/alpha/);
        await expect(main.locator('.view-lines')).toContainText('unsaved text');
        await switcher.click();
        await main.locator('.project-tile.running:not(.active)').click();
        await expect.poll(active).toMatch(/bravo/);
        expect(await second.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
        if (process.platform === 'linux') {
            await second.locator('.terminal-wrapper .xterm').first().click();
            await second.keyboard.type('echo $$ > terminal-state');
            await second.keyboard.press('Enter');
            const pid = await readFile(resolve(bravo, 'terminal-pid'), 'utf8');
            await expect.poll(() => readFile(resolve(bravo, 'terminal-state'), 'utf8').catch(() => '')).toBe(pid);
        }
        await second.getByLabel(/^Switch Project\b/).click();
        await second.getByLabel('Close bravo', { exact: true }).click();
        await expect.poll(() => second.isClosed()).toBe(true);
        await expect.poll(active).toMatch(/alpha/);
        expect(await count()).toBe(1);
        await switcher.click();
        await expect(
            main.locator('.project-tile:not(.running)').and(main.getByTitle(bravo, { exact: true }))
        ).toBeVisible();
    } finally {
        await app.close();
    }
});

test('restart restores the active project and its peers in one native window', async ({}, info) => {
    const app = await launch(info);
    try {
        await openSecond(app, await app.firstWindow(), info.outputPath('bravo'));
    } finally {
        await app.close();
    }
    const restored = await launch(info, true);
    try {
        await expect
            .poll(
                () =>
                    restored.evaluate(({ webContents }) =>
                        webContents.getAllWebContents().map((contents) => contents.getTitle())
                    ),
                { timeout: 15000 }
            )
            .toEqual(expect.arrayContaining([expect.stringMatching(/alpha/), expect.stringMatching(/bravo/)]));
        expect(await restored.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
        await expect
            .poll(() => restored.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getTitle()))
            .toMatch(/bravo/);
    } finally {
        await restored.close();
    }
});
