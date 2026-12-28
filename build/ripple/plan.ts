/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, readFileSync } from "node:fs";
import { classifier, parseConfig, type PathConfig } from "./classify.ts";
import {
  dependencyImpact,
  runnerImpact,
  runnerScripts,
  type PackageConfig,
  type RunnerRoot,
} from "./packageImpact.ts";

interface Config extends PathConfig {
  packages?: PackageConfig;
  pathAliases?: Record<string, string>;
}

// Only short-circuit to the full suite. A narrower selection needs Ripple's base and head declaration graphs.
export function fullSuiteReason(
  config: Config,
  changed: Set<string>,
  files: Set<string>,
  read: (file: string) => string,
  base: Record<string, string> = {},
): string | undefined {
  const { runEverything, isModule, excluded } = classifier(config);
  for (const file of changed) {
    const reason = runEverything(file);
    if (reason !== undefined) {
      return `${reason} (${file})`;
    }
  }

  const packages = {
    ...config.packages,
    aliases: Object.keys(config.pathAliases ?? {}),
  };
  const impact = dependencyImpact(packages, {
    before: base["package.json"],
    after:
      changed.has("package.json") && files.has("package.json")
        ? read("package.json")
        : undefined,
    lockChanged: changed.has("package-lock.json"),
    lockBefore: base["package-lock.json"],
    lockAfter:
      (changed.has("package.json") || changed.has("package-lock.json")) &&
      files.has("package-lock.json")
        ? read("package-lock.json")
        : undefined,
  });
  if (impact.runAll) {
    return impact.runAll;
  }

  const isScript = (file: string) =>
    /\.[cm]?[jt]s$/.test(file) && !file.endsWith(".d.ts");
  const scanner = new Bun.Transpiler({
    loader: "ts",
    trimUnusedImports: true,
    deadCodeElimination: false,
  });
  if (
    impact.packages.length ||
    [...changed].some((file) => isScript(file) && !isModule(file))
  ) {
    const roots: RunnerRoot[] = [];
    for (const file of files) {
      const group = isScript(file) ? runEverything(file) : undefined;
      if (group !== undefined) {
        roots.push({ path: file, group, scope: "all" });
      }
    }
    const scan = (file: string) =>
      scanner.scanImports(read(file)).map((spec) => spec.path);
    const walk = runnerScripts(
      roots,
      files,
      (path) => isScript(path) && !isModule(path) && !excluded(path),
    );
    let batch = walk.next();
    while (!batch.done) {
      batch = walk.next(batch.value.map(scan));
    }
    const { runAll } = runnerImpact(packages, impact, batch.value, changed);
    if (runAll) {
      return runAll;
    }
  }

  // A module with unknown dependencies makes selective testing unsafe.
  for (const file of files) {
    if (isModule(file)) {
      const source = read(file);
      try {
        scanner.scanImports(source);
      } catch {
        return `parse error (${file})`;
      }
    }
  }
}

if (import.meta.main) {
  const config = parseConfig(
    readFileSync(import.meta.dir + "/vscode.jsonc", "utf8"),
  );
  const base = process.argv[2];
  const changed = (
    await Bun.$`git diff --name-only --no-renames -z ${base} HEAD --`.text()
  )
    .split("\0")
    .filter(Boolean);
  const files = (await Bun.$`git ls-files -z`.text())
    .split("\0")
    .filter(Boolean);
  const before: Record<string, string> = {};
  for (const file of ["package.json", "package-lock.json"]) {
    if (
      changed.includes(file) &&
      (await Bun.$`git ls-tree ${base} -- ${file}`.text())
    ) {
      before[file] = await Bun.$`git show ${base + ":" + file}`.text();
    }
  }
  const reason = fullSuiteReason(
    config,
    new Set(changed),
    new Set(files),
    (file) => readFileSync(file, "utf8"),
    before,
  );
  if (reason) {
    console.log(`Running all unit and integration tests: ${reason}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `Running all unit and integration tests: ${reason}\n`,
      );
    }
  } else {
    console.log("Declaration analysis required");
  }
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `semantic=${!reason}\n`);
  }
}
