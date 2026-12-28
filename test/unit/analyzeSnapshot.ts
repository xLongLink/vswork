/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// note: we use a fork here since we can't make a worker from the renderer process

const { fork } = require("child_process");
const workerData = process.env.SNAPSHOT_WORKER_DATA;
const fs: typeof import("node:fs") = require("fs");
const { pathToFileURL } = require("url");

if (!workerData) {
  const { join } = require("path");
  const { tmpdir } = require("os");

  exports.takeSnapshotAndCountClasses = async (
    currentTest: string,
    classes: string[],
  ) => {
    const cleanTitle = currentTest.replace(/[^\w]+/g, "-");
    const file = join(tmpdir(), `vscode-test-snap-${cleanTitle}.heapsnapshot`);

    const electron = process as NodeJS.Process & {
      takeHeapSnapshot?: (file: string) => void;
    };
    if (!electron.takeHeapSnapshot) {
      // node.js:
      const inspector: typeof import("node:inspector") = require("inspector");
      const session = new inspector.Session();
      session.connect();

      const fd = fs.openSync(file, "w");
      await new Promise<void>((resolve, reject) => {
        session.on("HeapProfiler.addHeapSnapshotChunk", (m) => {
          fs.writeSync(fd, m.params.chunk);
        });

        session.post("HeapProfiler.takeHeapSnapshot", (err) => {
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

    const worker = fork(__filename, {
      env: {
        ...process.env,
        SNAPSHOT_WORKER_DATA: JSON.stringify({
          path: file,
          classes,
        }),
      },
    });

    const promise = new Promise<number[]>((resolve, reject) => {
      worker.on(
        "message",
        (
          msg:
            { err: string; counts?: never } | { err?: never; counts: number[] },
        ) => {
          if (msg.err !== undefined) {
            reject(new Error(msg.err));
          } else {
            resolve(msg.counts);
          }
          worker.kill();
        },
      );
    });

    return { done: promise, file: pathToFileURL(file) };
  };
} else {
  const { path, classes } = JSON.parse(workerData);
  const { decode_bytes } = require("@vscode/v8-heap-parser");

  fs.promises
    .readFile(path)
    .then((buf) => decode_bytes(buf))
    .then((graph: { get_class_counts(names: string[]): Uint32Array }) =>
      graph.get_class_counts(classes),
    )
    .then(
      (counts) => process.send?.({ counts: Array.from(counts) }),
      (err) => process.send?.({ err: String(err.stack || err) }),
    );
}
