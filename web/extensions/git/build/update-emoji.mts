/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { writeFile } from 'node:fs/promises';

async function download(url: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to download ${url}: ${response.status}`);
    }
    return response.json();
}

const shortcodes = new Map<string, string>();
const github: Record<string, string | string[]> = await download(
    'https://raw.githubusercontent.com/milesj/emojibase/master/packages/data/en/shortcodes/github.raw.json'
);
for (const [points, aliases] of Object.entries(github)) {
    const emoji = String.fromCodePoint(...points.split('-').map((point) => parseInt(point, 16)));
    for (const alias of Array.isArray(aliases) ? aliases : [aliases]) {
        if (!shortcodes.has(alias)) {
            shortcodes.set(alias, emoji);
        }
    }
}

const { gitmojis }: { gitmojis: { code: string; emoji: string }[] } = await download(
    'https://raw.githubusercontent.com/carloscuesta/gitmoji/master/src/data/gitmojis.json'
);
for (const { code, emoji } of gitmojis) {
    const alias = code.startsWith(':') && code.endsWith(':') ? code.slice(1, -1) : code;
    if (!shortcodes.has(alias)) {
        shortcodes.set(alias, emoji);
    }
}

await writeFile(
    new URL('../resources/emojis.json', import.meta.url),
    JSON.stringify(Object.fromEntries([...shortcodes].sort()))
);
