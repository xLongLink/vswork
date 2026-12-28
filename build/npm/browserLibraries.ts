/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { build, write } from 'bun';

// Unbundled workbench windows and workers resolve relative ESM imports only.
const browserLibraries = [
    'src/core/src/browser/dompurify/dompurify',
    'src/core/src/common/yaml-parser',
    'src/core/src/common/marked/marked',
    'src/core/src/common/semver/semver',
    'src/core/src/common/jsonc-parser'
];

export async function buildBrowserLibraries(root: string) {
    await Promise.all(
        browserLibraries.map(async (entry) => {
            const base = path.join(root, entry);
            const { outputs } = await build({ entrypoints: [`${base}.d.ts`], target: 'browser' });
            await write(`${base}.js`, outputs[0]);
        })
    );
}
