/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, writeFile } from "node:fs/promises";

const manifest = new URL("../package.json", import.meta.url);
const automation = JSON.parse(await readFile(manifest, "utf8"));
const root = JSON.parse(
  await readFile(new URL("../../../package.json", import.meta.url), "utf8"),
);
automation.version = root.version;
await writeFile(manifest, JSON.stringify(automation, null, 2));
