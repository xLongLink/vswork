/* SPDX-License-Identifier: MIT */

import { bundle, packageTask, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  bundle: (args) => bundle("desktop", args),
  package: () => packageTask("vscode-min", () => import("./desktop.ts")),
});
