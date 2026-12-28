/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "path";
import { through } from "./streams.ts";
import pickle from "chromium-pickle-js";
import Filesystem from "asar/lib/filesystem.js";
import { BuildFile } from "./buildFiles.ts";
import { createGlobFilter } from "./changedFiles.ts";

export function createAsar(
  folderPath: string,
  unpackGlobs: string[],
  skipGlobs: string[],
  duplicateGlobs: string[],
  destFilename: string,
) {
  const shouldUnpackFile = createGlobFilter(unpackGlobs);
  const shouldSkipFile = createGlobFilter(skipGlobs, false);
  const shouldDuplicateFile = createGlobFilter(duplicateGlobs, false);

  const filesystem = new Filesystem(folderPath);
  const out: Buffer[] = [];

  // Keep track of pending inserts
  let pendingInserts = 0;
  let onFileInserted = () => {
    pendingInserts--;
  };

  // Do not insert twice the same directory
  const seenDir: { [key: string]: boolean } = {};
  const insertDirectoryRecursive = (dir: string) => {
    if (seenDir[dir]) {
      return;
    }

    let lastSlash = dir.lastIndexOf("/");
    if (lastSlash === -1) {
      lastSlash = dir.lastIndexOf("\\");
    }
    if (lastSlash !== -1) {
      insertDirectoryRecursive(dir.substring(0, lastSlash));
    }
    seenDir[dir] = true;
    filesystem.insertDirectory(dir);
  };

  const insertDirectoryForFile = (file: string) => {
    let lastSlash = file.lastIndexOf("/");
    if (lastSlash === -1) {
      lastSlash = file.lastIndexOf("\\");
    }
    if (lastSlash !== -1) {
      insertDirectoryRecursive(file.substring(0, lastSlash));
    }
  };

  const insertFile = (
    relativePath: string,
    stat: { size: number; mode: number },
    shouldUnpack: boolean,
  ) => {
    insertDirectoryForFile(relativePath);
    pendingInserts++;
    // Do not pass `onFileInserted` directly because it gets overwritten below.
    // Create a closure capturing `onFileInserted`.
    filesystem.insertFile(relativePath, shouldUnpack, { stat: stat }, {}).then(
      () => onFileInserted(),
      () => onFileInserted(),
    );
  };

  return through(
    function (file) {
      const relativePath = file.relative;
      const matchPath =
        path.sep === "\\" ? relativePath.replaceAll("\\", "/") : relativePath;
      const skip = shouldSkipFile(matchPath);
      if (skip || shouldDuplicateFile(matchPath)) {
        this.push(
          new BuildFile({
            base: ".",
            path: file.path,
            mode: file.mode,
            mtime: file.mtime,
            contents: file.contents,
          }),
        );
      }
      if (skip) {
        return;
      }
      const shouldUnpack = shouldUnpackFile(matchPath);
      insertFile(
        relativePath,
        { size: file.contents.length, mode: file.mode },
        shouldUnpack,
      );

      if (shouldUnpack) {
        // The file goes outside of xx.asar, in a folder xx.asar.unpacked
        const relative = path.relative(folderPath, file.path);
        this.push(
          new BuildFile({
            base: ".",
            path: path.join(destFilename + ".unpacked", relative),
            mode: file.mode,
            mtime: file.mtime,
            contents: file.contents,
          }),
        );
      } else {
        // The file goes inside of xx.asar
        out.push(file.contents);
      }
    },
    function (done) {
      const finish = () => {
        {
          const headerPickle = pickle.createEmpty();
          headerPickle.writeString(JSON.stringify(filesystem.header));
          const headerBuf = headerPickle.toBuffer();

          const sizePickle = pickle.createEmpty();
          sizePickle.writeUInt32(headerBuf.length);
          const sizeBuf = sizePickle.toBuffer();

          out.unshift(headerBuf);
          out.unshift(sizeBuf);
        }

        const contents = Buffer.concat(out);
        out.length = 0;

        this.push(
          new BuildFile({
            base: ".",
            path: destFilename,
            contents: contents,
          }),
        );
        done();
      };

      // Call finish() only when all file inserts have finished...
      if (pendingInserts === 0) {
        finish();
      } else {
        onFileInserted = () => {
          pendingInserts--;
          if (pendingInserts === 0) {
            finish();
          }
        };
      }
    },
  );
}
