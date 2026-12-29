/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { tmpdir } from 'os';

import { Queue } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { randomPath } from '@vswork/core/common/extpath.js';
import { resolveTerminalEncoding } from '@vswork/core/node/terminalEncoding.js';

export function hasStdinWithoutTty() {
    try {
        return !process.stdin.isTTY; // Via https://twitter.com/MylesBorins/status/782009479382626304
    } catch {
        // Windows workaround for https://github.com/nodejs/node/issues/11656
    }
    return false;
}

export function stdinDataListener(durationinMs: number): Promise<boolean> {
    return new Promise((resolve) => {
        const dataListener = () => resolve(true);

        // wait for 1s maximum...
        setTimeout(() => {
            process.stdin.removeListener('data', dataListener);

            resolve(false);
        }, durationinMs);

        // ...but finish early if we detect data
        process.stdin.once('data', dataListener);
    });
}

export function getStdinFilePath(): string {
    return randomPath(tmpdir(), 'code-stdin', 3);
}

async function createStdInFile(targetPath: string) {
    await fs.promises.appendFile(targetPath, '');
    await fs.promises.chmod(targetPath, 0o600); // Ensure the file is only read/writable by the user: https://github.com/microsoft/vscode-remote-release/issues/9048
}

export async function readFromStdin(targetPath: string, verbose: boolean, onEnd?: () => void): Promise<void> {
    const [initialEncoding, iconv] = await Promise.all([
        resolveTerminalEncoding(verbose), // respect terminal encoding when piping into file
        import('@vscode/iconv-lite-umd'), // lazy load encoding module for usage
        createStdInFile(targetPath) // make sure file exists right away (https://github.com/microsoft/vscode/issues/155341)
    ]);
    let encoding = initialEncoding;

    if (!iconv.default.encodingExists(encoding)) {
        console.log(`Unsupported terminal encoding: ${encoding}, falling back to UTF-8.`);
        encoding = 'utf8';
    }

    // Use a `Queue` to be able to use `appendFile`
    // which helps file watchers to be aware of the
    // changes because each append closes the underlying
    // file descriptor.
    // (https://github.com/microsoft/vscode/issues/148952)

    const appendFileQueue = new Queue();

    const decoder = iconv.default.getDecoder(encoding);

    process.stdin.on('data', (chunk) => {
        const chunkStr = decoder.write(chunk);
        appendFileQueue.queue(() => fs.promises.appendFile(targetPath, chunkStr))?.catch(onUnexpectedError);
    });

    process.stdin.on('end', () => {
        const end = decoder.end();

        appendFileQueue
            .queue(async () => {
                try {
                    if (typeof end === 'string') {
                        await fs.promises.appendFile(targetPath, end);
                    }
                } finally {
                    onEnd?.();
                }
            })
            ?.catch(onUnexpectedError);
    });
}
