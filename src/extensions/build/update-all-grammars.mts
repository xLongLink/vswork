/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dirname } from 'node:path';

import { $, file, Glob } from 'bun';

import { isJsonObject } from './json.mts';

if (import.meta.main) {
    await $`bun run setup`;
    const manifests = new Glob('src/extensions/*/package.json');
    for (const manifest of [...manifests.scanSync()].sort()) {
        const pkg: unknown = await file(manifest)
            .json()
            .catch(() => undefined);
        if (isJsonObject(pkg) && isJsonObject(pkg.scripts) && pkg.scripts['update-grammar']) {
            await $`bun run update-grammar`.cwd(dirname(manifest));
        }
    }

    process.exitCode = (await $`bun run test:integration`.nothrow()).exitCode;
}
