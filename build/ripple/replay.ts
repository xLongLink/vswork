/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { closeSync, openSync, writeFileSync } from "node:fs";

export interface ReplayStep {
  changed: number;
  changedDecls: number;
  modules: boolean;
  packages: number;
  runAll: string | null;
  runAllIntegration: string | null;
  ms: number;
  work: {
    total: number;
    fileAll: number;
    fileRuntime: number;
    decl: number;
    declTestFiles: number;
    declIntegrationTestFiles: number;
    hub: [string, number] | null;
    units: number;
  };
}

// Exact halfway values round to even in the original report.
function percent(share: number, width = 7) {
  const value = share * 100;
  const text = value % 1 === 0.25 ? `${Math.floor(value)}.2` : value.toFixed(1);
  return text.padStart(width) + "%";
}

function jsonShare(value: number) {
  const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
  if (value > 0 && value < 1e-5) {
    return rawJSON(value.toExponential());
  }
  return Number.isInteger(value) ? rawJSON(value.toFixed(1)) : value;
}

export function replayReporter(
  since: string,
  out: string | null,
  hubs: boolean,
) {
  const fd = out === null ? undefined : openSync(out, "w");
  const levels = [
    "everything",
    "file-level imports (incl. types)",
    "file-level runtime loads",
    "ripple: declaration-level",
  ];
  const columns = levels.map((): number[] => []);
  const widest = new Map<
    string,
    { commits: number; reach: number; sum: number }
  >();
  let moduleCommits = 0;
  let runAllCommits = 0;
  let elapsed = 0;

  function record(sha: string, subject: string, step: ReplayStep) {
    const {
      changed,
      changedDecls,
      modules,
      packages,
      runAll,
      runAllIntegration,
      work,
    } = step;
    const { declTestFiles, declIntegrationTestFiles, hub } = work;
    elapsed += step.ms;
    moduleCommits += Number(modules);
    runAllCommits += Number(runAll !== null);
    const fraction = (weight: number) =>
      runAll === null ? weight / work.total : 1;
    const fileAll = fraction(work.fileAll);
    const fileRuntime = fraction(work.fileRuntime);
    const decl = fraction(work.decl);
    [1, fileAll, fileRuntime, decl].forEach((value, i) =>
      columns[i].push(value),
    );
    if (hub) {
      const [name, reached] = hub;
      const stats = widest.get(name) ?? { commits: 0, reach: 0, sum: 0 };
      stats.commits++;
      stats.reach = Math.max(stats.reach, reached / work.units);
      stats.sum += decl;
      widest.set(name, stats);
    }
    if (fd !== undefined) {
      const start = subject.lastIndexOf("(#");
      const end = subject.indexOf(")", start + 2);
      const pr = start >= 0 && end >= 0 ? subject.slice(start + 2, end) : "";
      const row = {
        changed,
        changedDecls,
        decl: jsonShare(decl),
        declIntegrationTestFiles,
        declTestFiles,
        fileAll: jsonShare(fileAll),
        fileRuntime: jsonShare(fileRuntime),
        modules,
        packages,
        pr,
        runAll,
        runAllIntegration,
        sha,
      };
      writeFileSync(fd, JSON.stringify(row) + "\n");
    }
  }

  function finish(): [string, string | null] {
    if (fd !== undefined) {
      closeSync(fd);
    }
    const n = columns[0].length;
    const lines = [
      `replayed ${n} first-parent commits since ${since} (${moduleCommits} change modules, ${runAllCommits} run everything)`,
      `average time per commit (diff, analyze changed blobs, relink, select): ${Math.floor(elapsed / n)} ms`,
      "",
      "share of unit test work selected per commit (weighted by test count, run everything = 100%):",
      "level                                      mean      p50      p75      p90  selects 0",
    ];
    for (const [i, values] of columns.entries()) {
      if (n > 1 && values.some(Number.isNaN)) {
        return [
          lines.join("\n"),
          "cannot rank commits with undefined unit test shares (no unit tests)",
        ];
      }
      values.sort((a, b) => a - b);
      const quantile = (p: number) => percent(values[Math.round((n - 1) * p)]);
      const mean = values.reduce((sum, value) => sum + value, 0) / n;
      const zero = values.filter((value) => value === 0).length / n;
      lines.push(
        [
          levels[i].padEnd(38),
          percent(mean),
          quantile(0.5),
          quantile(0.75),
          quantile(0.9),
          percent(zero, 9),
        ].join(" "),
      );
    }
    if (hubs) {
      lines.push(
        "",
        "widest changed declaration in commits selecting >5% (points of the mean it explains):",
      );
      const ranked = [...widest].sort((a, b) => b[1].sum - a[1].sum);
      for (const [name, { sum, commits, reach }] of ranked.slice(0, 30)) {
        const points = (sum / n) * 100;
        const text = (
          points % 0.5 === 0.125 ? Math.floor(points * 100) / 100 : points
        ).toFixed(2);
        lines.push(
          `${text.padStart(6)} pts  ${String(commits).padStart(3)} commits  reaches ${percent(reach, 5)}  ${name}`,
        );
      }
    }
    return [lines.join("\n"), null];
  }
  return { record, finish };
}
