/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { spawnSync, write } from 'bun';

import { productOutput } from './layout.ts';

const root = path.join(import.meta.dirname, '../../..');

/**
 * Get the ISO date for the build. Uses the git commit date of HEAD
 * so that independent builds on different machines produce the same
 * timestamp (required for deterministic builds, e.g. macOS Universal).
 */
export function getGitCommitDate(): string {
    try {
        const result = spawnSync(['git', 'log', '-1', '--format=%cI', 'HEAD'], { cwd: root });
        if (result.success) {
            return result.stdout.toString().trim();
        }
    } catch {
        // Git is optional in source archives.
    }
    return new Date().toISOString();
}

/**
 * Writes a `outDir/date` file with the contents of the build
 * so that other tasks during the build process can use it and
 * all use the same date.
 */
export function writeISODate(outDir: string) {
    return write(path.join(root, outDir, 'date'), getGitCommitDate());
}

export function readISODate(outDir: string): string {
    const outDirectory = path.join(root, outDir);
    try {
        return fs.readFileSync(path.join(outDirectory, 'date'), 'utf8');
    } catch {
        // Packaging can also use the shared date recorded by the build orchestration.
        if (outDir !== productOutput) {
            return fs.readFileSync(path.join(root, productOutput, 'date'), 'utf8');
        }
        throw new Error(`Could not find date file in ${outDir}`);
    }
}
