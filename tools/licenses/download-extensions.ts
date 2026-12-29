/* SPDX-License-Identifier: MIT */

import { join } from 'node:path';

import { fetchUriText } from './apply-overrides.ts';
import { builtInExtensionLockfileUrl, readBuiltInExtensionManifest } from './scan-licenses.ts';

const root = join(import.meta.dirname, '../..');
const product: unknown = await Bun.file(join(root, 'product.json')).json();
for (const { name, repo, version } of readBuiltInExtensionManifest(product)) {
    const url = builtInExtensionLockfileUrl(repo, version);
    if (!url || !/^[\w-]+\.[\w.-]+$/.test(name)) {
        console.warn(`Skipping invalid extension metadata for ${name}@${version}`);
        continue;
    }
    await Promise.all(
        ['package.json', 'package-lock.json'].map(async (file) => {
            const body = await fetchUriText(new URL(file, url).href);
            if (!body) {
                console.warn(`Missing ${file} for ${name}@${version}`);
                return;
            }
            await Bun.write(join(root, 'extensionsCG', name, file), body);
        })
    );
}
