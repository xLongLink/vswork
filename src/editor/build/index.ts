/* SPDX-License-Identifier: MIT */

import { packageTask, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  package: ([target = "editor-distro"]) =>
    packageTask(target, () => import("./monaco.ts")),
});
