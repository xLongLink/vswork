/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const {
  runtimePath,
}: typeof import("../../../build/shared/layout.ts") = require("../../../build/shared/layout.ts");
const fs: typeof import("fs") = require("fs");
const { findFiles }: typeof import("../glob.mts") = require("../glob.mts");

/**
 * Finds the test files that a run of the Electron unit tests without `--run` loads, in the order in
 * which it loads them: the files that match `--runGlob`, or all test files, except those that match
 * `--excludeRunGlob`, and only those listed in `--runList`. The renderer loads them, and the main
 * process starts as many workers as they need (see parallel.mts).
 * @param out the output folder with the compiled test files
 * @returns the files, relative to `out`, and how many files `--runList` lists
 */
async function findTestFiles(
  opts: { runGlob?: string; excludeRunGlob?: string; runList?: string },
  out: string,
): Promise<{ files: string[]; listed: number | undefined }> {
  const pattern = opts.runGlob || "**/test/**/*.test.js";
  let files = findFiles(pattern, out);
  if (opts.excludeRunGlob) {
    const excludedFiles = new Set(findFiles(opts.excludeRunGlob, out));
    files = files.filter((file) => !excludedFiles.has(file));
  }
  if (!opts.runList) {
    return { files, listed: undefined };
  }
  // --runList: the listed test files as compiled modules relative to the output folder (src/editor/src/a.test.ts is vs/editor/a.test.js)
  const runList = new Set(
    fs
      .readFileSync(opts.runList, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/\\/g, "/"))
      .filter((line) => line.length > 0)
      .map((line) =>
        runtimePath(line.replace(/^src\//, "")).replace(/\.ts$/, ".js"),
      ),
  );
  return {
    files: files.filter((file) => runList.has(file)),
    listed: runList.size,
  };
}

function selectShard(
  files: string[],
  shard: string,
  timings: Record<string, number>,
  shared = new Set<string>(),
): Set<string> {
  const [index, count] = shard.split("/").map(Number);
  if (
    !/^\d+\/[1246]$/.test(shard) ||
    index < 1 ||
    index > count ||
    count > files.length
  ) {
    throw new Error(
      `Invalid Electron file shard ${shard} for ${files.length} files`,
    );
  }
  const weights = files.map((file) => ({
    file,
    weight: Math.max(1, timings[file] ?? 250),
  }));
  weights.sort(
    (a, b) =>
      b.weight - a.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0),
  );
  const loads = Array<number>(count).fill(0);
  const selected = new Set<string>();
  for (const { file, weight } of weights) {
    if (shared.has(file)) {
      selected.add(file);
      continue;
    }
    const target = loads.indexOf(Math.min(...loads));
    loads[target] += weight;
    if (target === index - 1) {
      selected.add(file);
    }
  }
  return selected;
}

module.exports = { findTestFiles, selectShard };
