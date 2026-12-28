/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "path";
import { readNativeBuildConfig } from "../npm/nativeBuildEnv.ts";

const root = path.dirname(path.dirname(import.meta.dirname));

export function getServerNodeVersion(rootDir: string = root): string {
  const remote = path.join(rootDir, "build/runtimes");
  const config = readNativeBuildConfig(remote);
  if (config?.runtime !== "node" || !config.target) {
    throw new Error(
      `The nativeBuild field of ${path.join(remote, "package.json")} must have the runtime "node" and a version.`,
    );
  }
  return config.target;
}

/**
 * Where the server's Node.js for this platform goes (see `bun run --cwd src/server node`).
 */
export function getServerNodePath(rootDir: string = root): string {
  const node = process.platform === "win32" ? "node.exe" : "node";
  return path.join(
    rootDir,
    ".build",
    "node",
    `v${getServerNodeVersion(rootDir)}`,
    `${process.platform}-${process.arch}`,
    node,
  );
}

if (import.meta.main) {
  console.log(getServerNodePath());
}
