/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from "bun";
import { watchBuild } from "./lib/watchBuild.ts";

const project = process.argv[2] ?? "tsconfig.json";
await watchBuild(
  process.cwd(),
  async () => {
    await $`bun check --no-script -p ${project} --incremental`.nothrow();
  },
  (file) => /\.(?:[mc]?ts|json)$/.test(file),
);
