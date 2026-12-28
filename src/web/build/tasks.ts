/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as task from "../../../build/lib/task.ts";

task.task("compile-web-extensions-build", async () =>
  (await import("../../extensions/build/package.mts")).packageWebExtensions(),
);

for (const name of [
  "vscode-web",
  "vscode-web-min",
  "vscode-web-ci",
  "vscode-web-min-ci",
]) {
  task.task(name, async () => {
    const { buildWeb } = await import("./package.ts");
    await buildWeb(name.includes("-min"), name.endsWith("-ci"));
  });
}
