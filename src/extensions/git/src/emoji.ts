/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

'use strict';
import { TextDecoder } from 'util';

import { Uri, workspace } from 'vscode';

import { getExtensionContext } from './main';

const emojiRegex = /:([-+_a-z0-9]+):/g;

let emojiMap: Record<string, string> | undefined;
let emojiMapPromise: Promise<void> | undefined;

export async function ensureEmojis() {
    if (emojiMap === undefined) {
        if (emojiMapPromise === undefined) {
            emojiMapPromise = loadEmojiMap();
        }
        await emojiMapPromise;
    }
}

async function loadEmojiMap() {
    const context = getExtensionContext();
    const uri = Uri.joinPath(context.extensionUri, 'resources', 'emojis.json');
    const data: unknown = JSON.parse(new TextDecoder('utf8').decode(await workspace.fs.readFile(uri)));
    if (!data || typeof data !== 'object') throw new Error('Invalid emoji map');
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(data)) {
        if (typeof value === 'string') map[key] = value;
    }
    emojiMap = map;
}

export function emojify(message: string) {
    if (emojiMap === undefined) {
        return message;
    }

    return message.replace(emojiRegex, (s, code: string) => {
        return emojiMap?.[code] || s;
    });
}
