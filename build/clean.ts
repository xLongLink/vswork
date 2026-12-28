/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm } from "node:fs/promises";
import path from "node:path";
import { bundleOutputs } from "./bundle/targets.ts";
import { moduleRoots } from "./shared/layout.ts";

const outputs = [
  "out",
  "out-build",
  ".build/build-fast/state.json",
  ".build/client-files.json",
  ...[...moduleRoots.keys()].map((name) => `src/${name}/dist`),
  ...Object.values(bundleOutputs).flatMap((dir) => [dir, `${dir}-min`]),
];

await Promise.all(
  outputs.map((dir) =>
    rm(path.resolve(import.meta.dirname, "..", dir), {
      recursive: true,
      force: true,
      maxRetries: 5,
    }),
  ),
);
console.log("Removed client and bundle outputs.");
