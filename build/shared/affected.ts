/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

import { moduleRoots, workspaceManifest } from './layout.ts';

const root = resolve(import.meta.dirname, '../..');
const components = new Set([...moduleRoots.keys(), 'artcraft', 'extensions', 'cli']);

export function affected(files: string[]) {
    const paths = new Set<string>();
    for (const file of files) {
        if (
            /^(?:[^/]+\.md$|docs\/|src\/resources\/readme\/|\.github\/(?:ISSUE_TEMPLATE\/|pull_request_template\.md$))/.test(
                file
            )
        ) {
            continue;
        }
        const [directory, component, entry] = file.split('/');
        if (directory !== 'src' || !components.has(component) || component === 'core') {
            return { full: true, paths: [] };
        }
        paths.add(component);
        if (['build', 'packaging', 'package.json'].includes(entry)) {
            paths.add('tooling');
        }
        if (component === 'artcraft') paths.add('workbench');
    }

    const manifests = [...components].map((name) => ({ name, pkg: workspaceManifest(resolve(root, 'src'), name) }));
    const suites = new Set<string>();
    // Set iteration visits newly added consumers. Test-only edges stop at the suite.
    for (const dependency of paths) {
        const id = `@vswork/${dependency}`;
        for (const { name, pkg } of manifests) {
            if (pkg.dependencies?.[id] || pkg.optionalDependencies?.[id]) {
                paths.add(name);
            } else if (pkg.devDependencies?.[id]) {
                suites.add(name);
            }
        }
    }
    return { full: false, paths: [...new Set([...paths, ...suites])] };
}

if (import.meta.main) {
    const diff = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
    });
    const { full, paths } = affected(diff.split('\0').filter(Boolean));
    console.log(`full=${full}`);
    console.log(`paths=${JSON.stringify(paths)}`);
}
