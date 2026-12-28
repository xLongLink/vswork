/* SPDX-License-Identifier: MIT */

import { bundle, runProject } from "@vswork/build";

async function packageServer([target = "vscode-reh-min"]: string[]) {
  await (await import("./package.ts")).packageServer(target);
}

await runProject(import.meta.dirname, {
  bundle: (args) => bundle("server", args),
  "bundle:web": (args) => bundle("server-web", args),
  package: packageServer,
  node: () => packageServer(["node"]),
  "package:web": () => packageServer(["vscode-reh-web-min"]),
});
