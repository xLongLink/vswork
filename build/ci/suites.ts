/* SPDX-License-Identifier: MIT */

import { appendFileSync, rmSync } from "node:fs";

const mandatory = [
  "src/core/src/test/common/arrays.test.ts",
  "src/editor/src/test/common/core/range.test.ts",
  "src/platform/src/files/test/browser/fileService.test.ts",
  "src/workbench/src/test/browser/parts/editor/editorInput.test.ts",
  "src/workbench/src/services/workingCopy/test/browser/storedFileWorkingCopy.test.ts",
];

interface Plan {
  select: boolean;
  unit: string[];
  integration: { select: boolean; files: string[] };
}

interface Scope {
  build: string;
  extensions: string;
  extensionSuites: string;
}

export function selectSuites(scope?: Scope, plan?: Plan) {
  const unit = plan?.select
    ? [...new Set([...plan.unit, ...mandatory])].sort()
    : undefined;
  const integration =
    plan?.select && plan.integration.select
      ? plan.integration.files
      : undefined;
  const suites = ["quality", "node"];
  const shards = !unit ? 6 : unit.length < 300 ? 1 : unit.length < 900 ? 2 : 4;
  for (let i = 1; i <= shards; i++) {
    suites.push(`electron-${i}-${shards}`);
  }
  if (!scope || scope.build === "true") {
    suites.push("build");
  }
  if (!integration || integration.length) {
    suites.push("integration");
  }
  let extensions = !scope || scope.extensions === "true";
  if (extensions && unit && scope?.extensionSuites) {
    suites.push("extensions");
    extensions = false;
  }
  return { suites, extensions, unit, integration };
}

if (import.meta.main) {
  const dir = ".build/test-plan";
  const scope = process.env.BASE_SHA
    ? JSON.parse(process.env.SCOPE!)
    : undefined;
  const plan =
    process.env.SELECTED === "true"
      ? await Bun.file(`${dir}/plan.json`).json()
      : undefined;
  const { suites, extensions, unit, integration } = selectSuites(scope, plan);
  for (const [name, files] of Object.entries({ unit, integration })) {
    const path = `${dir}/${name}.txt`;
    if (files) {
      await Bun.write(path, files.length ? files.join("\n") + "\n" : "");
    } else {
      rmSync(path, { force: true });
    }
  }
  appendFileSync(
    process.env.GITHUB_OUTPUT!,
    `suites=${JSON.stringify(suites)}\nextensions=${extensions}\nselected=${!!unit}\n`,
  );
}
