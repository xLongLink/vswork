/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { PassThrough, Readable, Transform, type TransformCallback } from 'node:stream';
import { finished } from 'node:stream/promises';

import { type BuildFile as File } from './buildFiles.ts';

export type ThroughStream = Transform;

export function through<T = File>(
    write?: (this: Transform, item: T) => void,
    flush?: (this: Transform, done: TransformCallback) => void
) {
    if (!write) return new PassThrough({ objectMode: true, flush });
    return new Transform({
        objectMode: true,
        transform(item: T, _encoding, done) {
            try {
                write.call(this, item);
                done();
            } catch (error) {
                done(error instanceof Error ? error : new Error(String(error)));
            }
        },
        flush
    });
}

export function merge(...inputs: (NodeJS.ReadableStream | NodeJS.ReadableStream[])[]): Transform {
    const output = new PassThrough({ objectMode: true });
    const sources = inputs.flat();
    let pending = sources.length;
    if (!pending) {
        output.end();
    }
    for (const source of sources) {
        source.once('error', (error: Error) => output.destroy(error));
        source.once('end', () => {
            if (--pending === 0) {
                output.end();
            }
        });
        source.pipe(output, { end: false });
    }
    return output.resume();
}

export function mapStream<I, O>(source: Readable, map: (item: I) => Promise<O | undefined>) {
    return source.map(map, { concurrency: 8 }).filter((value) => value !== undefined);
}

export function mapStreamSync<I, O>(map: (item: I) => O): Transform {
    return through<I>(function (item) {
        const value = map(item);
        if (value !== undefined) this.push(value);
    });
}

export function streamToPromise(stream: NodeJS.ReadableStream) {
    return finished(stream.resume(), { cleanup: true });
}
