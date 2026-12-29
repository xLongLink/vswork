/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import type { BundleTarget } from './targets.ts';

export async function runBundle(target: BundleTarget, minify: boolean, sourceMapBaseUrl?: string): Promise<void> {
    const args = ['src/workbench/build/bundle.ts', target];
    if (minify) {
        args.push('--minify');
    }
    if (sourceMapBaseUrl) {
        args.push('--source-map-base-url', sourceMapBaseUrl);
    }
    const child = Bun.spawn([process.execPath, ...args], {
        cwd: path.resolve(import.meta.dirname, '../../..'),
        stdio: ['inherit', 'inherit', 'inherit']
    });
    const code = await child.exited;
    if (code !== 0 || child.signalCode) {
        throw new Error(`${target} bundle failed: ${child.signalCode ?? code}`);
    }
}
