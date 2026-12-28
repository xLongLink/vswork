/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { globSync } from "node:fs";

export function findFiles(pattern: string, cwd: string): string[] {
  if (process.platform === "win32") {
    pattern = pattern.replaceAll("\\", "/");
  }
  const files: string[] = process.versions.bun
    ? [...new (require("bun").Glob)(pattern).scanSync({ cwd })]
    : globSync(pattern, { cwd });
  return files
    .map((file) => file.replaceAll("\\", "/"))
    .sort((a, b) => a.localeCompare(b));
}
