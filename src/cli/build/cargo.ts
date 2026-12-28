/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from "bun";
import { existsSync } from "node:fs";
import path from "node:path";
import { materializeNpmPackageVersion } from "../../../build/lib/npmPackage.ts";
import { watchBuild } from "../../../build/lib/watchBuild.ts";
import * as task from "../../../build/lib/task.ts";

const cli = path.resolve(import.meta.dirname, "..");
const openssl = path.join(cli, "openssl", "package");
const platform =
  process.platform === "win32"
    ? "windows-static-md"
    : process.platform === "darwin"
      ? "osx"
      : "linux";
const arch =
  process.arch === "arm64"
    ? "arm64"
    : process.arch === "arm" && platform === "linux"
      ? "arm"
      : "x64";
const libraries = path.join(openssl, "out", `${arch}-${platform}`);

async function build() {
  const env = existsSync(libraries)
    ? { OPENSSL_DIR: libraries, ...process.env }
    : process.env;
  await $`cargo --color always build`.cwd(cli).env(env).quiet();
}

async function compileCli() {
  try {
    await build();
  } catch (error) {
    if (
      existsSync(libraries) ||
      !(error instanceof $.ShellError) ||
      !error.stderr.includes("Could not find directory of OpenSSL installation")
    ) {
      throw error;
    }
    await materializeNpmPackageVersion(
      "@vscode/openssl-prebuilt",
      "0.0.11",
      openssl,
      "sha512-rjiSXtuQFN9zvvsUiouSynrK59cXrdQaOY/2D3dk6NWjYoSrI2Q4YfQAYNmNp/YunevGN2tTxQlI7k842HidkA==",
    );
    await build();
  }
}

const watchCli = () => watchBuild(path.join(cli, "src"), compileCli);

if (import.meta.main) {
  await (process.argv.includes("--watch") ? watchCli() : compileCli());
} else {
  task.task("compile-cli", compileCli);
  task.task("watch-cli", watchCli);
}
