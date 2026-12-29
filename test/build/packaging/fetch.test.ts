/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import http from 'http';
import type { AddressInfo } from 'net';
import { suite, test } from 'node:test';

import { fetchGithub, fetchUrl } from '../../../src/core/build/fetch.ts';

async function withServer<T>(handler: http.RequestListener, callback: (url: string) => Promise<T>): Promise<T> {
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
    });
    try {
        return await callback(`http://127.0.0.1:${(server.address() as AddressInfo).port}/file`);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => {
            server.close(resolve);
        });
    }
}

suite('fetchUrl', () => {
    test('rejects a corrupt download and verifies the retry', async () => {
        const checksumSha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
        let attempts = 0;
        await withServer(
            (_request, response) => response.end(++attempts === 1 ? 'corrupt' : 'abc'),
            async (url) => {
                const contents = await fetchUrl(url, { checksumSha256 }, 1, 0);
                assert.equal(contents.toString(), 'abc');
                await assert.rejects(fetchUrl(url, { checksumSha256: '0'.repeat(64) }, 0), /Checksum mismatch/);
            }
        );
    });

    test(
        'aborts a download whose body stops arriving and keeps one that arrives slowly',
        { timeout: 30_000 },
        async () => {
            const stalled = await withServer(
                (_request, response) => {
                    response.writeHead(200);
                    response.write('partial');
                },
                async (url) => {
                    const start = Date.now();
                    const message = await fetchUrl(url, { idleTimeout: 300 }, 0).then(
                        () => 'resolved',
                        (error: Error) => error.message
                    );
                    return { message, abortedBeforeTheWholeDownloadTimeout: Date.now() - start < 10_000 };
                }
            );

            const slow = await withServer(
                (_request, response) => {
                    response.writeHead(200);
                    let chunks = 0;
                    const interval = setInterval(() => {
                        response.write(`${chunks}`);
                        if (++chunks === 15) {
                            clearInterval(interval);
                            response.end();
                        }
                    }, 100);
                },
                async (url) => (await fetchUrl(url, { idleTimeout: 1000 }, 0)).toString()
            );

            assert.deepStrictEqual(
                { stalled, slow },
                {
                    stalled: { message: 'No data received for 300 ms', abortedBeforeTheWholeDownloadTimeout: true },
                    slow: '01234567891011121314'
                }
            );
        }
    );
});

suite('fetchGithub', () => {
    test('rejects missing or malformed release asset checksums before downloading', async () => {
        for (const checksumSha256 of ['', 'not-a-digest']) {
            await assert.rejects(
                fetchGithub('publisher/repo', { version: '1.0.0', name: 'extension.vsix', checksumSha256 }),
                /Missing or invalid SHA-256 for GitHub release asset/
            );
        }
    });
});
