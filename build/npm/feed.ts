/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { homedir } from "node:os";
import { join } from "node:path";
import { readFile, writeFile } from "node:fs/promises";

const tools =
  "https://pkgs.dev.azure.com/artifacts-public/PublicTools/_packaging/AzureArtifacts/npm/registry/";
const userConfig =
  process.env.npm_config_userconfig || process.env.NPM_CONFIG_USERCONFIG;
const provider = [
  process.execPath,
  "x",
  "--bun",
  "--ignore-scripts",
  "--registry",
  tools,
  "-p",
  "@microsoft/artifacts-npm-credprovider@1.2.2",
  "artifacts-npm-credprovider",
];
const force = process.argv.includes("--force");
const args = force ? ["--force"] : ["--help"];
if (force && userConfig) {
  args.push("--config-file", userConfig);
}
const exitCode = await Bun.spawn([...provider, ...args], {
  stdio: ["inherit", force ? "inherit" : "ignore", "inherit"],
}).exited;
if (exitCode || force) {
  process.exit(exitCode);
}

const config = userConfig || join(homedir(), ".npmrc");
const contents = await readFile(config, "utf8").catch((error) => {
  if (error.code !== "ENOENT") {
    throw error;
  }
  return "";
});
const registry =
  "registry=https://pkgs.dev.azure.com/monacotools/Monaco/_packaging/vscode/npm/registry/";
const key = /^[ \t]*registry[ \t]*=.*$/gim;
const newline = contents.includes("\r\n") ? "\r\n" : "\n";
const updated = key.test(contents)
  ? contents.replace(key, registry)
  : contents +
    (contents && !contents.endsWith("\n") ? newline : "") +
    registry +
    newline;
if (contents !== updated) {
  await writeFile(config, updated, { mode: 0o600 });
}
