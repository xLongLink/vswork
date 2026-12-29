/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { parse, type ParseError } from 'jsonc-parser';

interface Manifest {
    name?: string;
    dependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    os?: string | string[];
    cpu?: string | string[];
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

export interface BunLockfilePackageEntry {
    name: string;
    version: string;
    dev: boolean;
    os?: string[];
    integrity: string | undefined;
}

export function workspacePackages(lock: BunLock, workspace: string): BunLockfilePackageEntry[] {
    const project = lock.workspaces[workspace];
    const entries = new Map<string, BunLockfilePackageEntry>();
    const visited = new Set<string>();
    function visit(parent: string, deps: Manifest, dev: boolean) {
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
            const os = manifest?.os;
            if (!entries.has(id)) {
                entries.set(id, {
                    name: id.slice(0, at),
                    version,
                    integrity,
                    dev,
                    os: typeof os === 'string' ? [os] : os
                });
            }
            if (manifest) {
                visit(key, manifest, dev);
            }
        }
    }
    const parent = workspace ? (project.name ?? '') : '';
    visit(parent, project, false);
    visit(parent, { dependencies: project.devDependencies }, true);
    return [...entries.values()];
}

export function readBunLockfileImporters(file: string): Map<string, BunLockfilePackageEntry[]> {
    const lock = readBunLockfile(file);
    return new Map(Object.keys(lock.workspaces).map((dir) => [dir || '.', workspacePackages(lock, dir)]));
}

export function readBunSkippedPackages(root: string): Set<string> {
    const store = path.join(root, 'node_modules', '.bun');
    const skipped = new Set<string>();
    if (existsSync(store)) {
        for (const [id, , manifest] of Object.values(readBunLockfile(path.join(root, 'bun.lock')).packages)) {
            if (manifest?.cpu && ![manifest.cpu].flat().includes(process.arch)) {
                skipped.add(id);
            }
        }
    }
    return skipped;
}
