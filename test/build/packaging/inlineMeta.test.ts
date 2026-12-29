/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import path from 'path';
import { Readable } from 'stream';

import { BuildFile as File } from '../../../src/core/build/buildFiles.ts';
import { inlineMeta } from '../../../src/workbench/build/inlineMeta.ts';
import { type BuildTarget, getBootstrapEntryPointsForTarget } from '../../../src/workbench/build/targets.ts';
import { collectStream } from './collectStream.ts';

suite('Bootstrap package metadata', () => {
    const targets: { target: BuildTarget; files: string[] }[] = [
        { target: 'desktop', files: ['main.js', 'cli.js', 'bootstrap-fork.js'] },
        { target: 'server', files: ['server-main.js', 'server-cli.js', 'bootstrap-fork.js'] },
        { target: 'server-web', files: ['server-main.js', 'server-cli.js', 'bootstrap-fork.js'] },
        { target: 'web', files: [] }
    ];

    for (const { target, files } of targets) {
        test(`${target} uses the bundler's bootstrap files for metadata injection`, async () => {
            const filenames = ['main.js', 'cli.js', 'server-main.js', 'server-cli.js', 'bootstrap-fork.js', 'other.js'];
            const original =
                'export const config={BUILD_INSERT_PACKAGE_CONFIGURATION:"BUILD_INSERT_PACKAGE_CONFIGURATION"};';
            const packageJson = JSON.stringify({ name: 'Code - OSS', version: '1.0.0' });
            const stream = inlineMeta(
                Readable.from(
                    filenames.map(
                        (filename) =>
                            new File({
                                path: path.join(import.meta.dirname, filename),
                                contents: Buffer.from(original)
                            })
                    )
                ),
                { targetPaths: getBootstrapEntryPointsForTarget(target).map((entry) => `${entry}.js`), packageJson }
            );
            const output = await collectStream<File>(stream);
            assert.deepStrictEqual(
                output.map((file) => ({ name: file.basename, contents: file.contents?.toString() })),
                filenames.map((name) => ({
                    name,
                    contents: files.includes(name) ? `export const config=${packageJson};` : original
                }))
            );
        });
    }
});
