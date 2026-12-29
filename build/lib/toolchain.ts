/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

export function getPinnedBunVersion(root: string): string {
    const { packageManager } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
        packageManager?: unknown;
    };
    if (typeof packageManager !== 'string') return '';
    return /^bun@(\d+\.\d+\.\d+)$/.exec(packageManager)?.[1] ?? '';
}
