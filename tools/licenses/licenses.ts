/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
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

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function registrationsFor(manifest: string): Record<string, unknown>[] {
    const data: unknown = JSON.parse(licenseSection(manifest));
    if (!isRecord(data) || !Array.isArray(data.registrations) || !data.registrations.every(isRecord)) {
        throw new Error(`Invalid registrations in ${manifest}`);
    }
    return data.registrations;
}

export function componentVersion(manifest: string, name: string): string {
    const version = registrationsFor(manifest).find(
        ({ component }) => isRecord(component) && isRecord(component.git) && component.git.name === name
    )?.version;
    if (typeof version !== 'string' || !version) {
        throw new Error(`Missing ${name} version in ${manifest}`);
    }
    return version;
}

if (import.meta.main) {
    const registrations: Record<string, unknown>[] = [];
    for (const name of licenseSections().keys()) {
        if (path.basename(name) === 'cgmanifest.json') {
            registrations.push(...registrationsFor(name));
        }
    }
    writeFileSync(path.join(root, 'cgmanifest.json'), JSON.stringify({ registrations, version: 1 }, null, '\t') + '\n');
    writeFileSync(path.join(root, 'cglicenses.json'), licenseSection('cglicenses.json'));
}
