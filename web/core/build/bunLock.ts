/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';

import { parse, type ParseError } from 'jsonc-parser';

interface Manifest {
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
}

interface BunLock {
    workspaces: Record<string, Manifest>;
    packages: Record<string, [string, string?, Manifest?, string?]>;
}

export function parseBunLockfile(text: string): BunLock {
    const errors: ParseError[] = [];
    const lock = parse(text, errors, { allowTrailingComma: true }) as BunLock & { lockfileVersion: number };
    if (errors.length || lock?.lockfileVersion !== 2 || !lock.workspaces || !lock.packages) {
        throw new Error('Invalid Bun lockfile');
    }
    return lock;
}

export function readBunLockfile(file: string): BunLock {
    return parseBunLockfile(readFileSync(file, 'utf8'));
}

export function rootPackages(lock: BunLock) {
    const project = lock.workspaces[''];
    const entries = new Map<string, { name: string; version: string; integrity?: string }>();
    const visited = new Set<string>();
    function visit(parent: string, deps: Manifest) {
        for (const name of Object.keys({ ...deps.dependencies, ...deps.optionalDependencies })) {
            let prefix = parent;
            while (prefix && !lock.packages[`${prefix}/${name}`]) {
                prefix = prefix.replace(/(?:^|\/)(?:@[^/]+\/)?[^/]+$/, '');
            }
            const key = prefix ? `${prefix}/${name}` : name;
            if (visited.has(key)) {
                continue;
            }
            visited.add(key);
            const entry = lock.packages[key];
            if (!entry) {
                throw new Error(`Missing locked dependency ${name} of ${parent}`);
            }
            const [id, , manifest, integrity] = entry;
            const at = id.indexOf('@', 1);
            const version = id.slice(at + 1);
            if (/^(workspace|file|link):/.test(version)) {
                continue;
            }
            entries.set(id, { name: id.slice(0, at), version, integrity });
            if (manifest) {
                visit(key, manifest);
            }
        }
    }
    visit('', project);
    visit('', { dependencies: project.devDependencies });
    return [...entries.values()];
}
