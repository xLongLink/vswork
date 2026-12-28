/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export interface PlanInput {
  changedFiles: number;
  changedDeclarations: number;
  runAll: string | null;
  runAllIntegration: string | null;
  outDir: string | null;
  // Head snapshot order is UTF-8 path order, including when selection came from the base.
  tests: [
    path: string,
    role: "UnitTest" | "IntegrationTest",
    count: number,
    selected: boolean,
  ][];
}

export interface ReportInput extends PlanInput {
  affected?: { fileAll: number; fileRuntime: number; elapsedMs: number };
}

export function affectedReport(
  {
    tests,
    changedFiles,
    changedDeclarations,
    runAll,
    runAllIntegration,
  }: PlanInput,
  affected: NonNullable<ReportInput["affected"]>,
) {
  const files = tests.filter(
    ([, role, , selected]) =>
      selected ||
      runAll !== null ||
      (role === "IntegrationTest" && runAllIntegration !== null),
  );
  const reason =
    runAll !== null
      ? `; run everything: ${runAll}`
      : runAllIntegration !== null
        ? `; run every integration test: ${runAllIntegration}`
        : "";
  const { fileAll, fileRuntime, elapsedMs } = affected;
  return [
    files.map(([path]) => path + "\n").join(""),
    `${changedFiles} changed files, ${changedDeclarations} changed declarations -> ${files.length} test files (file-level: ${fileAll}, runtime file-level: ${fileRuntime})${reason} in ${elapsedMs} ms`,
  ];
}

function append(path: string | undefined, text: string) {
  if (path === undefined) {
    return;
  }
  const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND);
  try {
    writeFileSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

function writeList(path: string, select: boolean, files: string[]) {
  if (select && files.length) {
    writeFileSync(path, files.join("\n") + "\n");
  } else if (existsSync(path)) {
    unlinkSync(path);
  }
}

function details(
  kind: string,
  select: boolean,
  files: string[],
  total: number,
) {
  if (!select || !files.length) {
    return "";
  }
  const list = files.map((file) => `- \`${file}\`\n`).join("");
  return `<details><summary>Selected ${files.length} of ${total} ${kind} test files</summary>\n\n${list}\n</details>\n\n`;
}

export function preparePlan({
  tests,
  changedFiles,
  changedDeclarations,
  runAll,
  runAllIntegration,
  outDir,
}: PlanInput) {
  const unit: string[] = [];
  const files: string[] = [];
  let unitCount = 0;
  let total = 0;
  let selected = 0;
  for (const [path, role, count, included] of tests) {
    if (role === "UnitTest") {
      unitCount++;
      const weight = Math.max(count, 1);
      total += weight;
      if (included) {
        unit.push(path);
        selected += weight;
      }
    } else if (included) {
      files.push(path);
    }
  }
  const fraction = total ? selected / total : 0;
  const percent = fraction * 100;
  // Rust rounds exact ties to even; toFixed would round x.25 up to x.3.
  const display =
    percent % 1 === 0.25 ? `${Math.floor(percent)}.2` : percent.toFixed(1);
  const select = runAll === null;
  const reason = select
    ? `running the ${unit.length} unit test files the change can affect (${display}% of the unit test work)`
    : `running every unit test: ${runAll}`;
  const all = runAll ?? runAllIntegration;
  const integration = {
    files,
    reason:
      all === null
        ? `running the ${files.length} integration test files the change can affect`
        : `running every integration test: ${all}`,
    select: all === null,
  };
  const rounded = Math.round(fraction * 10000) / 10000;
  const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
  const share = Number.isInteger(rounded)
    ? rawJSON(rounded.toFixed(1))
    : rounded;
  const json = JSON.stringify({
    changedDeclarations,
    changedFiles,
    integration,
    reason,
    select,
    share,
    unit,
  });

  function write(env: NodeJS.ProcessEnv) {
    if (outDir !== null) {
      if (outDir) {
        mkdirSync(outDir, { recursive: true });
      }
      writeFileSync(join(outDir, "plan.json"), json);
      writeList(join(outDir, "unit.txt"), select, unit);
      writeList(join(outDir, "integration.txt"), integration.select, files);
    }
    append(env.GITHUB_OUTPUT, `select=${select}\n`);
    if (env.GITHUB_STEP_SUMMARY !== undefined) {
      append(
        env.GITHUB_STEP_SUMMARY,
        `### Unit test plan\n\n${changedFiles} changed files, ${changedDeclarations} changed declarations: ${reason}.\n\n` +
          details("unit", select, unit, unitCount) +
          `### Integration test plan\n\n${integration.reason}.\n\n` +
          details(
            "integration",
            integration.select,
            files,
            tests.length - unitCount,
          ),
      );
    }
  }
  return { json, reason, integrationReason: integration.reason, write };
}
