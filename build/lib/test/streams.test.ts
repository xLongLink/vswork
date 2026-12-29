/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { once } from 'events';
import { suite, test } from 'node:test';
import { Readable } from 'stream';

import { mapStream, merge, through } from '../streams.ts';
import { streamToPromise } from '../util.ts';
import { collectStream } from './collectStream.ts';

suite('build streams', () => {
    test('rejects a package if a merged stream fails after its sibling completes', async () => {
        const late = through();
        const result = streamToPromise(merge(Readable.from(['complete']), late));
        setImmediate(() => late.destroy(new Error('incomplete build')));
        await assert.rejects(result, /incomplete build/);
    });

    test('waits for the last source when merging streams', async () => {
        const last = through();
        const result = collectStream<string>(merge([Readable.from(['first']), last]));
        setImmediate(() => last.end('last'));
        assert.deepStrictEqual(await result, ['first', 'last']);
    });

    test('completes empty and non-empty merges for tasks that only listen for end', async () => {
        await Promise.all([once(merge([]), 'end'), once(merge(Readable.from([1, 2])), 'end')]);
    });

    test('rejects the merge when an asynchronous flush fails', async () => {
        const source = through(undefined, (done) => setImmediate(() => done(new Error('flush failed'))));
        const result = collectStream(merge(source, Readable.from(['other'])));
        source.end();
        await assert.rejects(result, /flush failed/);
    });

    test('waits for async mapping and skips items with no output', async () => {
        const result = mapStream(Readable.from([1, 2, 3]), (item: number) =>
            Promise.resolve(item % 2 ? item : undefined)
        );
        assert.deepStrictEqual(await collectStream(result), [1, 3]);
    });

    test('bounds concurrent mappings and emits results in input order', async () => {
        const input = Array.from({ length: 20 }, (_, i) => i);
        let inFlight = 0;
        let peak = 0;
        const output = mapStream(Readable.from(input), async (item: number) => {
            peak = Math.max(peak, ++inFlight);
            await new Promise<void>((resolve) => {
                setImmediate(item === 0 ? () => setImmediate(resolve) : resolve);
            });
            inFlight--;
            return item;
        });
        assert.deepStrictEqual(await collectStream(output), input);
        assert.strictEqual(peak, 8);
    });
});
