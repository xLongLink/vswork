/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from "bun";
import path from "node:path";

process.chdir(path.resolve(import.meta.dirname, "../../.."));
const args = process.argv.slice(2);
if (process.platform === "win32") {
  await $`cmd.exe /c build\\scripts\\code.bat ${args}`;
} else {
  await $`bash build/scripts/code.sh ${args}`;
}
