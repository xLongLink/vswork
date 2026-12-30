/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { runtimePath } from '../../web/core/build/layout.ts';
import { findFiles } from './glob.mts';

export async function readRunList(file: string | undefined): Promise<Set<string> | undefined> {
    if (!file) {
        return undefined;
    }
    const files = new Set<string>();
    for (const line of (await readFile(file, 'utf8')).split('\n')) {
        const source = line.trim().replaceAll('\\', '/');
        if (source) {
            files.add(runtimePath(source.replace(/^(?:web|api)\//, '')).replace(/\.ts$/, '.js'));
        }
    }
    return files;
}

export function discoverTestFiles(out: string, runList: ReadonlySet<string> | undefined, pattern?: string): string[] {
    const files = findFiles(pattern || '**/test/**/*.test.js', out);
    return runList ? files.filter((file) => runList.has(file)) : files;
}

/** --run accepts source paths and paths to compiled files relative to the working directory. */
export function resolveRunFile(file: string, out: string): string {
    file = file.replace(/^(?:web|api)\/(.*)$/, (_, name: string) => path.join(out, runtimePath(name)));
    return path.relative(out, file.replace(/\.ts$/, '.js'));
}
