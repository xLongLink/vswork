/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const language = process.argv[2];
if (language !== "css" && language !== "html") {
  throw new Error("Expected css or html");
}
const cwd = join(
  import.meta.dirname,
  "../../src/extensions",
  `${language}-language-features/server`,
);
const args = ["test", "--timeout", "60000", "./out/test/"];
if (process.env.MOCHA_GREP) {
  args.push("--test-name-pattern", process.env.MOCHA_GREP);
}
const ci =
  process.env.BUILD_ARTIFACTSTAGINGDIRECTORY || process.env.GITHUB_WORKSPACE;
if (ci) {
  const dir = join(ci, "test-results");
  mkdirSync(dir, { recursive: true });
  args.push(
    "--reporter=junit",
    "--reporter-outfile",
    join(
      dir,
      `${process.platform}-${process.arch}-integration-${language}-extension-tests-results.xml`,
    ),
  );
}
const result = spawnSync(process.execPath, args, { cwd, stdio: "inherit" });
if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
