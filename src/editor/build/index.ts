/* SPDX-License-Identifier: MIT */

import { packageTask, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  package: () => packageTask("editor-distro", () => import("./monaco.ts")),
});
