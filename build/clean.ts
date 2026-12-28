/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm } from "node:fs/promises";
import path from "node:path";
import { bundleOutputs } from "./bundle/targets.ts";
import { moduleRoots } from "./shared/layout.ts";
import { extensionProjects } from "../src/extensions/build/extensionProjects.mts";

const root = path.dirname(import.meta.dirname);
const outputs = [
  "out",
  "out-build",
  "out-editor-src",
  "out-monaco-editor-core",
  "test/monaco/esm-check/out",
  ".build/build-fast/state.json",
  ".build/client-files.json",
  ".build/components",
  ".build/test-plan",
  ".build/extensions",
  ".build/web/extensions",
  "out-src-mobile",
  "out-src-mobile-check",
  "out-src-monaco",
  "out-src-bundle-test",
  "out-src-resource-test",
  "out-src-standalone-test",
];

for (const [target, dir] of Object.entries(bundleOutputs)) {
  outputs.push(`out-src-${target}`, dir, `${dir}-min`);
}
for (const name of moduleRoots.keys()) {
  outputs.push(`src/${name}/dist`);
}
for (const project of extensionProjects) {
  const dir = path.dirname(project);
  outputs.push(`${dir}/out`, `${dir}/dist`);
}

await Promise.all(
  outputs.map((dir) =>
    rm(path.join(root, dir), {
      recursive: true,
      force: true,
      maxRetries: 5,
    }),
  ),
);
console.log("Removed client, extension and bundle outputs.");
