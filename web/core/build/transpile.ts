/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

import { build, write } from 'bun';

import { linkModules } from './layout.ts';

export const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Keeps build I/O comfortably below the Windows CRT's 8192 file-handle limit. */
export const MAX_CONCURRENT_FILE_OPERATIONS = 256;

export async function transpileFiles(
    root: string,
    destination: (source: string) => string,
    entrypoints: string[]
): Promise<void> {
    if (!entrypoints.length) {
        return;
    }
    const { outputs } = await build({
        root,
        entrypoints,
        external: ['*'],
        target: 'browser',
        format: 'esm',
        tsconfig: path.resolve(import.meta.dirname, '../../build/config/tsconfig.json'),
        sourcemap: 'external'
    });
    await mapWithConcurrency(outputs, MAX_CONCURRENT_FILE_OPERATIONS, async (output) => {
        if (output.kind !== 'entry-point') {
            return;
        }
        const map = (await output.sourcemap!.json()) as { sources: string[]; sourcesContent?: string[] };
        map.sources = [path.resolve(root, output.path.replace(/\.js$/, '.ts'))];
        delete map.sourcesContent;
        const encoded = Buffer.from(JSON.stringify(map)).toString('base64');
        const source = output.path.replaceAll('\\', '/').replace(/^\.\//, '');
        const code = linkModules(source, adjustEsmUrl(await output.text()));
        await write(destination(source), `${code}//# sourceMappingURL=data:application/json;base64,${encoded}\n`);
    });
}

export async function copyFile(srcPath: string, destPath: string): Promise<void> {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });

    await fs.promises.copyFile(srcPath, destPath);
}

export async function mapWithConcurrency<T, R>(
    items: readonly T[],
    concurrency: number,
    task: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
        throw new RangeError('Concurrency must be a positive integer.');
    }

    const results = new Array<R>(items.length);
    let nextIndex = 0;
    let firstError: { value: unknown } | undefined;

    async function worker(): Promise<void> {
        while (!firstError && nextIndex < items.length) {
            const index = nextIndex++;
            try {
                results[index] = await task(items[index], index);
            } catch (error) {
                firstError ??= { value: error };
            }
        }
    }

    const workerCount = Math.min(concurrency, items.length);
    await Promise.all(Array.from({ length: workerCount }, worker));

    if (firstError) {
        throw firstError.value;
    }

    return results;
}

function adjustEsmUrl(code: string): string {
    return code.replace(/\.ts(\?esm['"])/g, '.js$1');
}
