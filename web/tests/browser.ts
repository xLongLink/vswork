import { chromium } from 'playwright';

import { serve } from '../dev';

const token = Bun.env.VSWORK_TOKEN;
if (!token) throw new Error('Provide a test API token.');
const browser = await chromium.launch();
try {
    const server = serve(Number(Bun.env.WEB_TEST_PORT ?? 5173));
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
        async function connect(port: number, secret: string) {
            await launcher.getByRole('button', { name: 'Connect to Server' }).click();
            await launcher.getByLabel('API address').fill(`http://127.0.0.1:${port}`);
            await launcher.getByLabel('Access token').fill(secret);
            await launcher.getByRole('button', { name: 'Connect', exact: true }).click();
            return page.frameLocator(`iframe[title="project (127.0.0.1:${port})"]`);
        }
        const first = await connect(8787, token);
        const example = first.getByRole('treeitem', { name: 'example.txt' });
        await example.waitFor();
        if (
            await first
                .locator('.part.sidebar .pane-header')
                .filter({ hasText: /^(Outline|Timeline)$/i })
                .count()
        ) {
            throw new Error('Explorer still contains Outline or Timeline.');
        }
        if (await first.getByRole('tab', { name: /^Welcome\b/ }).count()) {
            throw new Error('Welcome opened when connecting to a project.');
        }
        await example.dblclick();
        const menu = first.locator('.part.titlebar .menubar');
        await menu.getByRole('menuitem').first().click();
        await first.locator('.monaco-menu').first().waitFor();
        await page.keyboard.press('Escape');
        await first.locator('.monaco-workbench.vs').waitFor();
        await page.emulateMedia({ colorScheme: 'dark' });
        await first.locator('.monaco-workbench.vs-dark').waitFor();
        await first
            .locator('.view-lines')
            .filter({ hasText: /browser\s+fixture/ })
            .first()
            .waitFor();
        await first.locator('.view-lines .view-line').first().click();
        await page.keyboard.press('Home');
        await page.keyboard.type('draft ');
        const draft = first.locator('.view-lines').filter({ hasText: /draft\s+browser/ });
        await draft.first().waitFor();
        await first.getByRole('button', { name: 'Switch Project' }).click();
        const second = await connect(8788, `${token}-second`);
        await second.getByRole('treeitem', { name: 'example.txt' }).dblclick();
        await second
            .locator('.view-lines')
            .filter({ hasText: /second\s+fixture/ })
            .first()
            .waitFor();
        await second.getByRole('tab', { name: /^Source Control/ }).click();
        await second.getByRole('treeitem', { name: /^example\.txt,/ }).click();
        await second
            .locator('.view-lines')
            .filter({ hasText: /-original\s*\+second\s+fixture/ })
            .first()
            .waitFor();
        await second.getByRole('button', { name: 'Stage Changes', exact: true }).click();
        await second.getByRole('treeitem', { name: 'Staged Changes', exact: true }).waitFor();
        await second.locator('.part.sidebar .view-line').first().click();
        await page.keyboard.type('Browser commit');
        await second.getByRole('button', { name: 'Commit Staged Changes' }).click();
        await second.getByRole('treeitem', { name: /^example\.txt,/ }).waitFor({ state: 'hidden' });
        await second.getByRole('button', { name: 'Switch Project' }).click();
        await launcher.getByRole('button', { name: /8787.*Connected/ }).click();
        await draft.first().waitFor();
        if (await page.evaluate((secret) => JSON.stringify(localStorage).includes(secret), token)) {
            throw new Error('The launcher persisted credentials.');
        }
    } finally {
        await server.stop(true);
    }
} finally {
    await browser.close();
}
