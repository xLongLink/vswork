/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { existsSync } from "node:fs";
import path from "node:path";
import { shouldDownloadElectron } from "./electronVersion.ts";

const rootDir = path.resolve(import.meta.dirname, "..", "..");

async function runBun(...args: string[]) {
  const code = await Bun.spawn([process.execPath, ...args], {
    cwd: rootDir,
    stdio: ["inherit", "inherit", "inherit"],
  }).exited;
  if (code !== 0) {
    process.exit(code);
  }
}

if (import.meta.main) {
  if (!existsSync(path.join(rootDir, "node_modules/.bun"))) {
    await runBun("install", "--frozen-lockfile");
  }
  if (shouldDownloadElectron(rootDir)) {
    await runBun("run", "electron");
  }
  if (!existsSync(path.join(rootDir, "out"))) {
    await runBun("run", "compile");
  }

  // Can't require this until after dependencies are installed
  const { getBuiltInExtensions } = await import("./builtInExtensions.ts");
  await getBuiltInExtensions();
}
