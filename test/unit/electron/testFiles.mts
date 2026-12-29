/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findFiles } from '../glob.mts';
import { discoverTestFiles, readRunList } from '../testFiles.mts';

/**
 * Finds the test files that a run of the Electron unit tests without `--run` loads, in the order in
 * which it loads them: the files that match `--runGlob`, or all test files, except those that match
 * `--excludeRunGlob`, and only those listed in `--runList`. The renderer loads them, and the main
 * process starts as many workers as they need (see parallel.mts).
 * @param out the output folder with the compiled test files
 * @returns the files, relative to `out`, and how many files `--runList` lists
 */
export async function findTestFiles(
    opts: { runGlob?: string; excludeRunGlob?: string; runList?: string },
    out: string
): Promise<{ files: string[]; listed: number | undefined }> {
    const runList = await readRunList(opts.runList);
    let files = discoverTestFiles(out, runList, opts.runGlob);
    if (opts.excludeRunGlob) {
        const excludedFiles = new Set(findFiles(opts.excludeRunGlob, out));
        files = files.filter((file) => !excludedFiles.has(file));
    }
    return { files, listed: runList?.size };
}
