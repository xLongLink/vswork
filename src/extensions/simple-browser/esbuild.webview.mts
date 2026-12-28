/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import path from "path";
import { resolvePackageDirectory } from "../esbuild-common.mts";
import { buildWebview } from "../esbuild-webview-common.mts";

const icons = path.join(
  resolvePackageDirectory(import.meta.dirname, "@vscode/codicons"),
  "dist",
  "codicon.css",
);
await buildWebview(
  import.meta.dirname,
  "preview-src",
  "media",
  ["index.ts", icons],
  {
    format: "iife",
    loader: { ".ttf": "dataurl" },
  },
);
