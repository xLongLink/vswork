/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { EventEmitter } from "events";
EventEmitter.defaultMaxListeners = 100;

import "../src/cli/build/cargo.ts";
import { checkPackages, runHygiene } from "./ci/hygiene.ts";
import "../src/server/build/package.ts";
import "../src/desktop/build/scan.ts";
import "../src/desktop/build/desktop.ts";
import "../src/desktop/build/linux.ts";
import "../src/web/build/tasks.ts";
import "../src/desktop/build/windows.ts";
import { monacoTypecheckTask } from "../src/editor/build/monaco.ts";
import {
  compileExtensionMediaTask,
  compileExtensionsTask,
  watchExtensionsTask,
} from "../src/extensions/build/tasks.mts";
import * as compilation from "./lib/compilation.ts";
import * as task from "./lib/task.ts";
import { compileClient } from "./shared/compile.ts";
import { transpileClient } from "./shared/index.ts";

task.task("check-package-json", async () => checkPackages());
task.task("hygiene", runHygiene);

// Extension point names
task.task(compilation.compileExtensionPointNamesTask);

// API proposal names
task.task(compilation.checkApiProposalNamesTask);
task.task(compilation.compileApiProposalNamesTask);
task.task(compilation.watchApiProposalNamesTask);

// Client Transpile
task.task(
  "transpile-client",
  task.series(compilation.copyCodiconsTask, () => transpileClient("out")),
);

// Fast compile for development time
const compileClientTask = task.define("compile-client", compileClient);
task.task(compileClientTask);

const watchClientTask = task.define(
  "watch-client",
  task.parallel(
    compilation.watchTypeCheckTask,
    compilation.watchApiProposalNamesTask,
    compilation.watchExtensionPointNamesTask,
    compilation.watchCodiconsTask,
  ),
);
task.task(watchClientTask);

// All
const _compileTask = task.define(
  "compile",
  task.parallel(
    monacoTypecheckTask,
    compileClientTask,
    compileExtensionsTask,
    compileExtensionMediaTask,
  ),
);
task.task(_compileTask);

task.task(
  task.define("watch", task.parallel(watchClientTask, watchExtensionsTask)),
);

// Default
task.task("default", _compileTask);

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.includes("--list")) {
    console.log([...task.names()].sort().join("\n"));
  } else {
    const firstOption = args.findIndex((arg) => arg.startsWith("-"));
    const names = firstOption < 0 ? args : args.slice(0, firstOption);
    await task.run(names.length ? names : ["default"]);
  }
}
