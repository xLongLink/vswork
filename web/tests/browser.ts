import { chromium } from 'playwright';

import { serve } from '../dev';

const token = Bun.env.VSWORK_TOKEN;
if (!token) throw new Error('Provide a test API token.');
const browser = await chromium.launch();
try {
    const server = serve(5173);
    try {
        const page = await browser.newPage({ colorScheme: 'dark' });
        await page.goto(server.url.href);
        const launcher = page.frameLocator('#projects-window');
        await launcher.locator('.part.titlebar .menubar').getByRole('menuitem').first().click();
        await launcher.locator('.monaco-menu').first().waitFor();
        await page.keyboard.press('Escape');
        await launcher.getByRole('heading', { name: 'Projects' }).waitFor();
        const background = () =>
            launcher.locator('.projects-view').evaluate((el) => getComputedStyle(el).backgroundColor);
        const dark = await background();
        await page.emulateMedia({ colorScheme: 'light' });
        if ((await background()) === dark) throw new Error('Projects did not follow the browser theme.');
        await launcher.getByRole('button', { name: 'Open Folder' }).waitFor();
        await launcher.getByRole('button', { name: 'Connect to Server' }).click();
        await launcher.getByRole('button', { name: 'Cancel' }).click();
        await launcher.getByRole('heading', { name: 'Projects' }).waitFor();
        await launcher.getByRole('button', { name: 'Connect to Server' }).click();
        await launcher.getByLabel('Access token').fill(token);
        await launcher.getByRole('button', { name: 'Connect', exact: true }).click();
        await launcher.getByRole('button', { name: /^project/ }).click();
        const example = page.getByRole('treeitem', { name: 'example.txt' });
        await example.waitFor();
        if (
            await page
                .locator('.part.sidebar .pane-header')
                .filter({ hasText: /^(Outline|Timeline)$/i })
                .count()
        ) {
            throw new Error('Explorer still contains Outline or Timeline.');
        }
        if (await page.getByRole('tab', { name: /^Welcome\b/ }).count()) {
            throw new Error('Welcome opened when connecting to a project.');
        }
        await example.dblclick();
        const menu = page.locator('.part.titlebar .menubar');
        await menu.getByRole('menuitem').first().click();
        await page.locator('.monaco-menu').first().waitFor();
        await page.keyboard.press('Escape');
        await page.locator('.monaco-workbench.vs').waitFor();
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.locator('.monaco-workbench.vs-dark').waitFor();
        await page
            .locator('.view-lines')
            .filter({ hasText: /browser\s+fixture/ })
            .first()
            .waitFor();
    } finally {
        await server.stop(true);
    }
} finally {
    await browser.close();
}
