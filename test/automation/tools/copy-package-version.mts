/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { writeFile } from "node:fs/promises";
import automation from "../package.json" with { type: "json" };
import root from "../../../package.json" with { type: "json" };

const manifest = new URL("../package.json", import.meta.url);

await writeFile(
  manifest,
  JSON.stringify({ ...automation, version: root.version }, null, 2),
);
