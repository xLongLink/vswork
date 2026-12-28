/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { build, write } from "bun";
import path from "node:path";

// Unbundled workbench windows and workers resolve relative ESM imports only.
export const browserLibraries = [
  "src/core/src/browser/dompurify/dompurify",
  "src/core/src/common/yaml-parser",
  "src/core/src/common/marked/marked",
  "src/core/src/common/semver/semver",
  "src/core/src/common/jsonc-parser",
];

if (import.meta.main) {
  const root = path.resolve(import.meta.dirname, "../..");
  await Promise.all(
    browserLibraries.map(async (entry) => {
      const base = path.join(root, entry);
      const { outputs } = await build({
        entrypoints: [`${base}.d.ts`],
        target: "browser",
      });
      await write(`${base}.js`, outputs[0]);
    }),
  );
}
