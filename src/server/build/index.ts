/* SPDX-License-Identifier: MIT */

import { bundle, packageTask, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  bundle: (args) => bundle("server", args),
  "bundle:web": (args) => bundle("server-web", args),
  package: () => packageTask("vscode-reh-min", () => import("./package.ts")),
  "package:web": () =>
    packageTask("vscode-reh-web-min", () => import("./package.ts")),
});
