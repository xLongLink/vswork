/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Duplex } from 'node:stream';
import path from 'path';

import { BuildFile } from '@vswork/core/build/buildFiles.ts';
import { createGlobFilter } from '@vswork/core/build/glob.ts';
import Filesystem from 'asar/lib/filesystem.js';
import pickle from 'chromium-pickle-js';

export function createAsar(
    folderPath: string,
    unpackGlobs: string[],
    skipGlobs: string[],
    duplicateGlobs: string[],
    destFilename: string
) {
    const shouldUnpackFile = createGlobFilter(unpackGlobs);
    const shouldSkipFile = createGlobFilter(skipGlobs, false);
    const shouldDuplicateFile = createGlobFilter(duplicateGlobs, false);

    const filesystem = new Filesystem(folderPath);
    const out: Buffer[] = [];

    const directories = new Set([path.resolve(folderPath)]);
    function insertDirectory(directory: string) {
        if (directories.has(directory)) return;
        const parent = path.dirname(directory);
        if (parent === directory) throw new Error(`Outside ASAR root: ${directory}`);
        insertDirectory(parent);
        filesystem.insertDirectory(directory);
        directories.add(directory);
    }

    return Duplex.from(async function* (files: AsyncIterable<BuildFile>) {
        for await (const file of files) {
            const matchPath = file.relative.replaceAll(path.sep, '/');
            const skip = shouldSkipFile(matchPath);
            if (skip || shouldDuplicateFile(matchPath)) {
                yield new BuildFile({ ...file, base: '.' });
            }
            if (skip) continue;
            const unpack = shouldUnpackFile(matchPath);
            insertDirectory(path.dirname(file.path));
            const stat = { size: file.contents.length, mode: file.mode };
            await filesystem.insertFile(file.path, unpack, { stat }, {});
            if (unpack) {
                yield new BuildFile({
                    ...file,
                    base: '.',
                    path: path.join(destFilename + '.unpacked', path.relative(folderPath, file.path))
                });
            } else {
                out.push(file.contents);
            }
        }
        const header = pickle.createEmpty();
        header.writeString(JSON.stringify(filesystem.header));
        const data = header.toBuffer();
        const size = pickle.createEmpty();
        size.writeUInt32(data.length);
        yield new BuildFile({ path: destFilename, contents: Buffer.concat([size.toBuffer(), data, ...out]) });
    });
}
