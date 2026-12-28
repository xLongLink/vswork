/* SPDX-License-Identifier: MIT */

import path from "node:path";
import { checkApiProposalNames } from "../lib/apiProposalNames.ts";
import { runBundle } from "../bundle/run.ts";
import { transpileClient } from "../shared/index.ts";
import { buildExtensionMedia } from "../lib/extensionMedia.ts";
import { getVersion } from "../lib/getVersion.ts";
import { copyCodicons } from "../lib/prepareClient.ts";
import { runTypeScript } from "../lib/typescript.ts";

const root = path.resolve(import.meta.dirname, "../..");

const steps = {
  async prepare() {
    copyCodicons();
    const { packageNonNativeExtensions } = await import("../lib/extensions.ts");
    await packageNonNativeExtensions();
    await buildExtensionMedia(false, ".build/extensions");
  },
  typecheck: () =>
    runTypeScript(path.join(root, "build/config/tsconfig.json"), "typecheck"),
  transpile: () => transpileClient("out-build"),
  bundle: runBundle,
};

export async function runCoreCI(pr: boolean, build = steps) {
  checkApiProposalNames(process.cwd());
  await build.prepare();
  await Promise.all([build.typecheck(), build.transpile()]);
  if (pr) {
    return;
  }
  const sourceMaps = `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core`;
  await Promise.all([
    build.bundle("desktop", true, sourceMaps),
    build.bundle("server", true, sourceMaps),
    build.bundle("server-web", true, sourceMaps),
  ]);
}

if (import.meta.main) {
  await runCoreCI(process.argv.includes("--pr"));
}
