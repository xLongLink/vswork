/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Duplex,
  PassThrough,
  Readable,
  Transform,
  type TransformCallback,
} from "node:stream";
import { type BuildFile as File } from "./buildFiles.ts";

export type ThroughStream = Transform;

export function through<T = File>(
  write?: (this: Transform, item: T) => void,
  flush?: (this: Transform, done: TransformCallback) => void,
) {
  return new Transform({
    objectMode: true,
    transform(item: T, _encoding, done) {
      try {
        if (write) {
          write.call(this, item);
        } else {
          this.push(item);
        }
        done();
      } catch (error) {
        done(error);
      }
    },
    flush,
  });
}

export function merge(
  ...inputs: (NodeJS.ReadableStream | NodeJS.ReadableStream[])[]
): Transform {
  const output = new PassThrough({ objectMode: true });
  const sources = inputs.flat();
  let pending = sources.length;
  if (!pending) {
    output.end();
  }
  for (const source of sources) {
    source.once("error", (error) => output.destroy(error));
    source.once("end", () => {
      if (--pending === 0) {
        output.end();
      }
    });
    source.pipe(output, { end: false });
  }
  return output.resume();
}

export function mapStream<I, O>(
  map: (item: I, done: (err?: Error | null, result?: O) => void) => void,
): Duplex {
  return Duplex.from(async function* (source: AsyncIterable<I>) {
    const results = Readable.from(source).map(
      (item) =>
        new Promise<O | undefined>((resolve, reject) => {
          map(item, (err, result) => (err ? reject(err) : resolve(result)));
        }),
      { concurrency: 8 },
    );
    for await (const result of results) {
      if (result !== undefined) {
        yield result;
      }
    }
  });
}

export function mapStreamSync<I, O>(map: (item: I) => O): Transform {
  return new Transform({
    objectMode: true,
    transform(item: I, _encoding, done) {
      try {
        done(undefined, map(item));
      } catch (err) {
        done(err);
      }
    },
  });
}
