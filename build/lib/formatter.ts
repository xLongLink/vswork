/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "node:path";
import { splitFiles } from "./changedFiles.ts";

const root = path.resolve(import.meta.dirname, "../..");

export function checkFormatting(
  paths: readonly string[],
  input?: Buffer,
): boolean {
  let valid = true;
  for (const batch of splitFiles(paths)) {
    const args = input ? ["--stdin-filepath", batch[0]] : batch;
    const result = Bun.spawnSync(
      [
        process.execPath,
        "fmt",
        "--check",
        "--no-error-on-unmatched-pattern",
        ...args,
      ],
      {
        cwd: root,
        stdin: input ?? "ignore",
        windowsHide: true,
      },
    );
    if (!result.success && result.exitCode !== 1) {
      throw new Error(
        result.stderr.toString() ||
          `bun fmt failed: ${result.signalCode ?? result.exitCode}`,
      );
    }
    if (!result.success) {
      valid = false;
      console.error(input ? batch[0] : result.stdout.toString().trim());
    }
  }
  return valid;
}
