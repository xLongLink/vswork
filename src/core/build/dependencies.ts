/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import { createRequire } from 'node:module';
import path from 'path';

import { BuildFile } from './buildFiles.ts';
import { through } from './streams.ts';

const root = fs.realpathSync(path.resolve(import.meta.dirname, '../../..'));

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
export function getProductionDependencies(folderPath: string): IProductionDependency[] {
    const project = fs.realpathSync(folderPath);
    const result = new Map<string, IProductionDependency>();
    const queue = [{ source: project, folder: project }];
    for (const { source, folder } of queue) {
        const file = path.join(source, 'package.json');
        const manifest: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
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
 * Returns a stream that moves the files of production dependencies, read from their `source`
 * folders, to their `folder` (see {@link getProductionDependencies}). Files outside of these
 * folders pass unchanged. With Bun's hoisted linker the folders are the same, and the stream
 * changes nothing.
 *
 * With the isolated linker, it drops the commands that Bun links for the dependencies of each
 * package in the store (`node_modules/.bin`), which point into the store. The product doesn't ship
 * the commands of nested packages with either linker: the packaging filters drop dot folders.
 */
export function toPackagedLayout(dependencies: readonly IProductionDependency[]): NodeJS.ReadWriteStream {
    // The hoisted layout can have a package in several folders, which share its folder in the store.
    const moved = new Map<string, IProductionDependency[]>();
    for (const dependency of dependencies) {
        if (dependency.source !== dependency.folder) {
            moved.set(dependency.source, [...(moved.get(dependency.source) ?? []), dependency]);
        }
    }
    if (moved.size === 0) {
        return through();
    }
    return through(function (file: BuildFile) {
        for (let current = file.path; path.dirname(current) !== current; current = path.dirname(current)) {
            const destinations = moved.get(current);
            if (destinations) {
                const relative = path.relative(current, file.path);
                const [first, second] = relative.split(path.sep);
                if (first === 'node_modules' && second === '.bin') {
                    return;
                }
                // Create every copy before emitting any: the streams downstream can change a file
                // synchronously when it is emitted (for example its source map URL).
                const copies = destinations.map((dependency, index) => {
                    const copy =
                        index === 0
                            ? file
                            : new BuildFile({
                                  cwd: file.cwd,
                                  base: file.base,
                                  path: file.path,
                                  mode: file.mode,
                                  mtime: file.mtime,
                                  contents: Buffer.from(file.contents)
                              });
                    copy.path = path.join(dependency.folder, relative);
                    return copy;
                });
                for (const copy of copies) {
                    this.push(copy);
                }
                return;
            }
        }
        this.push(file);
    });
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

/**
 * Returns the production dependencies of the project in `folderPath` (see
 * {@link getProductionDependencies}), to package in a flat layout: the layout of an install of the
 * project on its own, whatever its workspace hoisted next to it.
 */
export function getFlatProductionDependencies(folderPath: string): IFlatProductionDependency[] {
    return toFlatProductionDependencies(getProductionDependencies(folderPath));
}
