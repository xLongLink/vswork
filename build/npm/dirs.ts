/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from "fs";

const manifest = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);
export const workspaceMembers: string[] = ["", ...manifest.workspaces];

export const separateRoots = ["build", "build/runtimes"];

/**
 * Distro folders, present only when the distro is checked out in `.build/distro`. Each one is a
 * separate Bun install root, never a workspace member.
 */
export const distroRoots = existsSync(
  `${import.meta.dirname}/../../.build/distro/npm`,
)
  ? [
      ".build/distro/npm",
      ".build/distro/npm/remote",
      ".build/distro/npm/remote/web",
    ]
  : [];
