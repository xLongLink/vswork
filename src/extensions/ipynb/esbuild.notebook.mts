/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { buildWebview } from "../esbuild-webview-common.mts";

await buildWebview(import.meta.dirname, "notebook-src", "notebook-out", [
  "cellAttachmentRenderer.ts",
]);
