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
        await page.getByRole('heading', { name: 'Projects' }).waitFor();
        const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const dark = await background();
        await page.emulateMedia({ colorScheme: 'light' });
        if ((await background()) === dark) throw new Error('Projects did not follow the browser theme.');
        await page.getByRole('button', { name: 'Open Folder' }).waitFor();
        await page.getByRole('button', { name: 'Connect to Server' }).click();
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.getByRole('heading', { name: 'Projects' }).waitFor();
        await page.getByRole('button', { name: 'Connect to Server' }).click();
        await page.getByLabel('Access token').fill(token);
        await page.getByRole('button', { name: 'Connect', exact: true }).click();
        await page.getByRole('button', { name: /^project/ }).click();
        await page.getByRole('treeitem', { name: 'example.txt' }).dblclick();
        await page.locator('.part.titlebar .menubar').getByRole('menuitem', { name: 'File', exact: true }).click();
        await page.getByRole('menuitem', { name: /^New Text File/ }).first().waitFor();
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
