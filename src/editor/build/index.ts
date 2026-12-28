/* SPDX-License-Identifier: MIT */

import { runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  package: async ([target = "editor-distro"]) =>
    (await import("./monaco.ts")).packageEditor(target),
});
