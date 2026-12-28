/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm } from "node:fs/promises";
import path from "node:path";
import { bundleOutputs } from "./bundle/targets.ts";
import { moduleRoots } from "./shared/layout.ts";
import { extensionProjects } from "../src/extensions/build/extensionProjects.mts";

const targets = Object.keys(bundleOutputs);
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
  ...[...moduleRoots.keys()].map((name) => `src/${name}/dist`),
  ...extensionProjects.flatMap((project) =>
    ["out", "dist"].map((dir) => path.join(path.dirname(project), dir)),
  ),
  ...[
    ...targets,
    "mobile",
    "mobile-check",
    "monaco",
    "bundle-test",
    "resource-test",
    "standalone-test",
  ].map((target) => `out-src-${target}`),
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
console.log("Removed client, extension and bundle outputs.");
