/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const sections = new Map<string, string>();

export function licenseSections(): ReadonlyMap<string, string> {
    if (!sections.size) {
        const text = readFileSync(path.join(root, 'LICENSE'), 'utf8').replaceAll('\r\n', '\n');
        const parts = text.split(/^=== (.+) ===\n\n/m);
        for (let i = 1; i < parts.length; i += 2) {
            const name = parts[i];
            if (sections.has(name) || !parts[i + 1].trim() || name.includes('\\') || name.split('/').includes('..')) {
                throw new Error(`Invalid LICENSE section: ${name}`);
            }
            sections.set(name, parts[i + 1].trimEnd() + '\n');
        }
    }
    return sections;
}

export function licenseSection(name: string): string {
    const text = licenseSections().get(name);
    if (!text) {
        throw new Error(`Missing LICENSE section: ${name}`);
    }
    return text;
}
