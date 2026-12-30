/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import { createRequire } from 'node:module';
import path from 'path';

const root = fs.realpathSync(path.resolve(import.meta.dirname, '../..'));

export interface IProductionDependency {
    readonly folder: string;
    readonly source: string;
}

function dependencyNames(value: unknown, file: string): string[] {
    if (value === undefined) {
        return [];
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`Expected a dependency map in ${file}`);
    }
    return Object.keys(value);
}

/** Resolve installed sources and their production paths in the packaged layout. */
export function getProductionDependencies(
    folderPath: string,
    entryDependencies?: Record<string, string>
): IProductionDependency[] {
    const project = fs.realpathSync(folderPath);
    const result = new Map<string, IProductionDependency>();
    const queue = [{ source: project, folder: project }];
    for (const { source, folder } of queue) {
        const file = path.join(source, 'package.json');
        const manifest: unknown =
            folder === project && entryDependencies
                ? { dependencies: entryDependencies }
                : JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
            throw new Error(`Invalid package manifest: ${file}`);
        }
        const required = dependencyNames('dependencies' in manifest ? manifest.dependencies : undefined, file);
        const optional = new Set(
            dependencyNames('optionalDependencies' in manifest ? manifest.optionalDependencies : undefined, file)
        );
        const locations = createRequire(file)
            .resolve.paths('package')!
            .filter((dir) => dir.startsWith(project + path.sep) || dir.startsWith(root + path.sep));
        const packaged = createRequire(path.join(folder, 'package.json')).resolve.paths('package')!;
        for (const name of new Set([...required, ...optional])) {
            const location = locations
                .map((dir) => path.join(dir, name))
                .find((dir) => fs.existsSync(path.join(dir, 'package.json')));
            if (!location) {
                if (optional.has(name)) {
                    continue;
                }
                throw new Error(`Missing dependency ${name} of ${file}`);
            }
            const dependency = fs.realpathSync(location);
            const top = path.join(project, 'node_modules', name);
            const visible = packaged.map((dir) => result.get(path.join(dir, name))).find(Boolean);
            if (visible?.source === dependency) {
                continue;
            }
            if (visible && packaged.some((dir) => result.get(path.dirname(dir))?.source === dependency)) {
                throw new Error(`Cannot package cyclic dependency ${name} of ${file}`);
            }
            const destination = visible ? path.join(folder, 'node_modules', name) : top;
            const item = { folder: destination, source: dependency };
            result.set(destination, item);
            queue.push(item);
        }
    }
    return [...result.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

/**
 * A production dependency to package at `node_modules/<name>`, where `<name>` is the name that it is
 * installed under: its `folder` relative to `base`.
 */
export interface IFlatProductionDependency extends IProductionDependency {
    /** The folder whose `node_modules` holds the package in the hoisted layout. */
    readonly base: string;
}

/**
 * Maps production dependencies to a flat layout: each one at `node_modules/<name>`, wherever the
 * install put it (in the project's `node_modules`, a parent's, or nested in another package). Throws
 * when two packages have the same name, which a flat layout can't hold.
 */
export function toFlatProductionDependencies(
    dependencies: readonly IProductionDependency[]
): IFlatProductionDependency[] {
    const nodeModules = `${path.sep}node_modules${path.sep}`;
    const result = new Map<string, IFlatProductionDependency>();
    for (const dependency of dependencies) {
        const index = dependency.folder.lastIndexOf(nodeModules);
        if (index === -1) {
            throw new Error(`${dependency.folder} is not in a node_modules folder.`);
        }
        const name = dependency.folder
            .slice(index + nodeModules.length)
            .split(path.sep)
            .join('/');
        const existing = result.get(name);
        if (existing) {
            throw new Error(
                `Production dependencies ${existing.folder} and ${dependency.folder} are both named ${name}, so they can't both be packaged at node_modules/${name}.`
            );
        }
        result.set(name, { ...dependency, base: dependency.folder.slice(0, index) });
    }
    return [...result.values()];
}
