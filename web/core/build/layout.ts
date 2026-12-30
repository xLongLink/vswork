/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from 'node:fs';
import { basename, join, posix, resolve } from 'node:path';

export const clientOutput = '.build/out';
export const productOutput = '.build/out-build';

// These module IDs are also used by the worker loader, localization and extension host.
export const moduleRoots = new Map([
    ['core', 'vs/base'],
    ['platform', 'vs/platform'],
    ['editor', 'vs/editor'],
    ['workbench', 'vs/workbench'],
    ['desktop', 'vs/code'],
    ['web', 'vs/code/browser'],
    ['server', 'vs/server']
]);

export function componentPath(name: string) {
    return name === 'server' ? 'api/server' : `web/${name}`;
}

export function currentComponent() {
    const component = basename(process.cwd());
    if (
        !moduleRoots.has(component) ||
        process.cwd() !== resolve(import.meta.dirname, '../../..', componentPath(component))
    ) {
        throw new Error(`Unknown component: ${component}`);
    }
    return component;
}

interface WorkspaceManifest {
    name: string;
    dependencies: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
}

export function workspaceManifest(root: string, name: string) {
    return JSON.parse(readFileSync(join(root, componentPath(name), 'package.json'), 'utf8')) as WorkspaceManifest;
}

export function workspaceDependencies(root: string, components: readonly string[], tests = false) {
    const built = new Set<string>();
    const visiting = new Set<string>();
    const queue = new Set(components);
    function visit(name: string) {
        if (built.has(name)) return;
        if (!moduleRoots.has(name) || visiting.has(name)) {
            throw new Error(`Invalid workspace dependency: ${[...visiting, name].join(' → ')}`);
        }
        visiting.add(name);
        const pkg = workspaceManifest(root, name);
        for (const id of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
            if (id.startsWith('@vswork/')) visit(id.slice('@vswork/'.length));
        }
        visiting.delete(name);
        built.add(name);
        if (tests) {
            for (const id of Object.keys(pkg.devDependencies ?? {})) {
                if (id.startsWith('@vswork/')) queue.add(id.slice('@vswork/'.length));
            }
        }
    }
    for (const name of queue) visit(name);
    return [...built];
}

export function workspacePath(id: string): string {
    return id.replace(/^@vswork\/([^/]+)\/(tests\/)?/, (_, name, tests) => `${name}/${tests ?? 'src/'}`);
}

export function runtimePath(source: string): string {
    if (source.startsWith('workbench/src/api/vscode-dts/')) {
        return source.slice('workbench/src/api/'.length);
    }
    const match = /^([^/]+)\/(src|tests)\/(.+)$/.exec(source);
    if (!match) {
        return source;
    }
    const [, name, tree, file] = match;
    const root = moduleRoots.get(name);
    if (!root) {
        return source;
    }
    if (tree === 'tests') {
        // Runners and fixture URLs use test/ immediately before the environment.
        const layer = /(?:^|\/)(?:browser|common|node|electron-[^/]+|worker)\//.exec(file);
        const offset = layer && layer.index > 0 ? layer.index + 1 : 0;
        return `${root}/${file.slice(0, offset)}test/${file.slice(offset)}`;
    }
    if (/^(?:bootstrap-[^/]+|main|mainImpl|cli|server-main|server-cli)\.[jt]s$/.test(file)) {
        return file;
    }
    if (/^(?:nls|amdX|monaco\.d)\.[jt]s$/.test(file)) {
        return `vs/${file}`;
    }
    return `${root}/${file}`;
}

export function linkModules(source: string, code: string): string {
    const output = runtimePath(source);
    const base = posix.dirname(output);
    return code.replace(
        /(\bfrom\s*|\bimport\s*(?:\(\s*)?|\bmodule\s+)(['"])(@vswork\/[^'"\n]+|\.[^'"\n]+)\2/g,
        (whole, prefix, quote, id: string) => {
            const target = id.startsWith('.') ? posix.join(posix.dirname(source), id) : workspacePath(id);
            const linked = target.startsWith('extensions/') ? `../../web/${target}` : runtimePath(target);
            if (target === linked || posix.join(base, id) === linked) {
                return whole;
            }
            const relative = posix.relative(base, linked);
            return prefix + quote + (relative.startsWith('.') ? relative : './' + relative) + quote;
        }
    );
}
