/* SPDX-License-Identifier: MIT */

import { bundle, runProject } from "@vswork/build";

await runProject(import.meta.dirname, {
  bundle: (args) => bundle("web", args),
  test: () => import("../../../build/bundle/checkMobileBoundary.ts"),
});
