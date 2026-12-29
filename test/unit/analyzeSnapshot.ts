/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// note: we use a fork here since we can't make a worker from the renderer process

import { fork } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const workerData = process.env.SNAPSHOT_WORKER_DATA;

export async function takeSnapshotAndCountClasses(currentTest: string, classes: string[]) {
    const cleanTitle = currentTest.replace(/[^\w]+/g, '-');
    const file = join(tmpdir(), `vscode-test-snap-${cleanTitle}.heapsnapshot`);

    const electron: NodeJS.Process & { takeHeapSnapshot?: (file: string) => void } = process;
    if (!electron.takeHeapSnapshot) {
        // node.js:
        const inspector = await import('node:inspector');
        const session = new inspector.Session();
        session.connect();

        const fd = fs.openSync(file, 'w');
        await new Promise<void>((resolve, reject) => {
            session.on('HeapProfiler.addHeapSnapshotChunk', (m) => {
                fs.writeSync(fd, m.params.chunk);
            });

            session.post('HeapProfiler.takeHeapSnapshot', (err) => {
                session.disconnect();
                fs.closeSync(fd);
                if (err) {
                    reject(err);
                } else {
                    resolve();
                }
            });
        });
    } else {
        // electron exposes this nice method for us:
        electron.takeHeapSnapshot(file);
    }

    const worker = fork(import.meta.filename, {
        env: { ...process.env, SNAPSHOT_WORKER_DATA: JSON.stringify({ path: file, classes }) }
    });

    const promise = new Promise<number[]>((resolve, reject) => {
        worker.on('message', (msg: { err: string; counts?: never } | { err?: never; counts: number[] }) => {
            if (msg.err !== undefined) {
                reject(new Error(msg.err));
            } else {
                resolve(msg.counts);
            }
            worker.kill();
        });
    });

    return { done: promise, file: pathToFileURL(file) };
}

async function countClasses(data: string) {
    const input: unknown = JSON.parse(data);
    if (
        !input ||
        typeof input !== 'object' ||
        !('path' in input) ||
        typeof input.path !== 'string' ||
        !('classes' in input) ||
        !Array.isArray(input.classes) ||
        !input.classes.every((name: unknown) => typeof name === 'string')
    ) {
        throw new Error('Invalid snapshot worker data');
    }
    const { decode_bytes } = await import('@vscode/v8-heap-parser');
    const graph = decode_bytes(await fs.promises.readFile(input.path));
    return graph.get_class_counts(input.classes);
}

if (workerData) {
    void countClasses(workerData).then(
        (counts) => process.send?.({ counts: Array.from(counts) }),
        (err: unknown) => process.send?.({ err: String(err instanceof Error ? err.stack || err : err) })
    );
}
