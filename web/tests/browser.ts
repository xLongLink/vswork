import { chromium } from 'playwright';

import { serve } from '../dev';

const token = Bun.env.VSWORK_TOKEN;
if (!token) throw new Error('Provide a test API token.');
const browser = await chromium.launch();
try {
    const server = serve(5173);
    try {
        const page = await browser.newPage();
        await page.goto(server.url.href);
        await page.getByLabel('Access token').fill(token);
        await page.getByRole('button', { name: 'Connect', exact: true }).click();
        await page.getByRole('button', { name: /^project/ }).click();
        await page.getByRole('treeitem', { name: 'example.txt' }).dblclick();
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
