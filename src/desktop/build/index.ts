/* SPDX-License-Identifier: MIT */

import { bundle, packageTask, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  bundle: (args) => bundle("desktop", args),
  package: ([target = "vscode-min"]) =>
    packageTask(target, async () => {
      await import("./desktop.ts");
      if (target === "--list" || target.startsWith("vscode-win32-"))
        await import("./windows.ts");
      if (target === "--list" || target.startsWith("vscode-linux-"))
        await import("./linux.ts");
    }),
});
