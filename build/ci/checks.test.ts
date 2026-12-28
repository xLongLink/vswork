/* SPDX-License-Identifier: MIT */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseConfig } from "../ripple/classify.ts";
import { dispatch } from "../ripple/cli.ts";
import {
  analysisCache,
  applyChanges,
  blobs,
  changes,
  firstParentCommits,
  repoRoot,
  runHistory,
  tree,
} from "../ripple/git.ts";
import {
  dependencyImpact,
  runnerImpact,
  type RunnerScript,
} from "../ripple/packageImpact.ts";
import { fullSuiteReason } from "../ripple/plan.ts";
import {
  affectedReport,
  preparePlan,
  type PlanInput,
} from "../ripple/planOutput.ts";
import { replayReporter } from "../ripple/replay.ts";
import { runnerParser } from "../ripple/runner.ts";
import { selectSuites } from "./suites.ts";

const { selectShard } = createRequire(import.meta.url)(
  "../../test/unit/electron/testFiles.ts",
);

test("Ripple runner imports follow value bindings across edits and isolate parse failures", () => {
  const scan = runnerParser(
    [],
    ["loadModule"],
    readFileSync(new URL("../ripple/runnerPlugin.ts", import.meta.url), "utf8"),
  );
  const source = `import { café } from 'library';
		interface Keys { [café]: typeof café }
		function run(café: Keys) { return café; }
		loadModule('driver');`;
  const [first, broken] = scan({
    runners: [
      ["runner.ts", source],
      ["broken.ts", "const x = ;"],
    ],
  });
  assert.deepEqual(first?.specs, ["driver"]);
  assert.equal(broken, null);
  const [changed, repaired] = scan({
    runners: [
      ["runner.ts", source + "run(café);"],
      ["broken.ts", `require('helper');`],
    ],
  });
  assert.deepEqual(changed?.specs, ["library", "driver"]);
  assert.deepEqual(repaired?.specs, ["helper"]);
});

test("Ripple replay streams weighted shares and distinguishes hub reach from selected work", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ripple replay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "rows.jsonl");
  const replay = replayReporter("2002-01-01", path, true);
  const step = {
    changed: 1,
    changedDecls: 1,
    modules: true,
    packages: 0,
    runAll: null,
    runAllIntegration: null,
    ms: 1,
  };
  const work = {
    total: 16,
    fileAll: 16,
    fileRuntime: 4,
    decl: 1,
    declTestFiles: 1,
    declIntegrationTestFiles: 0,
    units: 4,
  };
  replay.record("a", "change (#1) (#2)", {
    ...step,
    work: { ...work, hub: ["lib.ts#add", 2] },
  });
  const first = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(first.pr, "2");
  assert.equal(first.decl, 1 / 16);
  assert.equal(first.fileRuntime, 1 / 4);
  replay.record("b", "docs", {
    ...step,
    modules: false,
    work: {
      ...work,
      hub: null,
      decl: 0,
      declTestFiles: 0,
      fileRuntime: 0,
      fileAll: 0,
    },
  });
  const [summary, error] = replay.finish();
  assert.equal(error, null);
  assert.match(
    summary,
    /declaration-level\s+3\.1%\s+6\.2%\s+6\.2%\s+6\.2%\s+50\.0%/,
  );
  assert.match(
    summary,
    /3\.12 pts\s+1 commits\s+reaches\s+50\.0%\s+lib.ts#add/,
  );
  assert.match(readFileSync(path, "utf8").split("\n")[1], /"decl":0\.0,/);
});

test("Ripple follows the first parent across a merge from a nested repository path", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ripple history-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { ...process.env, GIT_COMMITTER_DATE: "2001-01-01T00:00:00Z" };
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.org",
        ...args,
      ],
      { cwd, env },
    )
      .toString()
      .trim();
  git("init", "-q");
  const nested = join(cwd, "nested");
  mkdirSync(nested);
  const repo = await repoRoot(nested);
  assert.equal(realpathSync(repo), realpathSync(cwd));
  const empty = git("write-tree");
  const base = git("commit-tree", empty, "-m", "base");
  writeFileSync(join(cwd, "runner.ts"), "run()");
  git("add", "runner.ts");
  const left = git("commit-tree", git("write-tree"), "-p", base, "-m", "left");
  const right = git("commit-tree", empty, "-p", base, "-m", "right");
  env.GIT_COMMITTER_DATE = "2003-01-01T00:00:00Z";
  const merge = git(
    "commit-tree",
    empty,
    "-p",
    left,
    "-p",
    right,
    "-m",
    "merge\tΔ",
  );
  assert.deepEqual(
    await firstParentCommits(repo, { after: base, until: merge }),
    [
      [left, base, "left"],
      [merge, left, "merge\tΔ"],
    ],
  );
  assert.deepEqual(
    await firstParentCommits(repo, {
      since: "2002-01-01T00:00:00Z",
      until: merge,
    }),
    [[merge, left, "merge\tΔ"]],
  );
  await assert.rejects(
    firstParentCommits(repo, { after: "missing-revision", until: merge }),
    /git log/,
  );

  const lines: string[] = [];
  const history = runHistory(
    repo,
    { after: base, until: merge, test: "a.int.ts" },
    replayReporter,
    {
      async snapshot(entries) {
        assert.deepEqual(entries, await tree(repo, base));
        return 0;
      },
      async blame({ changes: diff }) {
        assert.equal(diff[0].path, "runner.ts");
        if (diff[0].new === null) {
          throw new Error("missing blob");
        }
        return {
          selected: false,
          integration: true,
          runAll: null,
          runAllIntegration: "runner",
        };
      },
      async replay() {
        assert.fail("unexpected replay");
      },
      async print(line) {
        lines.push(line);
      },
    },
  );
  await assert.rejects(history, /missing blob/);
  assert.deepEqual(lines, [
    `${left.slice(0, 12)} left  [run every integration test: runner]`,
  ]);
});

test("Ripple reads historical binary blobs in order and reports a rename as deletion and addition", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ripple snapshot-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd })
      .toString()
      .trim();
  git("init", "-q");
  const bytes = Buffer.from([0, 10, 255, 13, 128, 0]);
  writeFileSync(join(cwd, "old name"), bytes);
  writeFileSync(join(cwd, "empty"), "");
  writeFileSync(join(cwd, "changed"), "before");
  writeFileSync(join(cwd, "\uE000"), "retained");
  git("add", ".");
  const base = git("write-tree");
  git("mv", "old name", "🚀");
  writeFileSync(join(cwd, "changed"), "after");
  git("add", "changed");
  const head = git("write-tree");
  writeFileSync(join(cwd, "🚀"), "working tree");
  const original = await tree(cwd, base);
  const entries = new Map(original);
  const id = entries.get("old name")!;
  const diff = await changes(cwd, base, head);
  assert.deepEqual(
    diff.filter((change) => change.path !== "changed"),
    [
      { path: "old name", old: id, new: null },
      { path: "🚀", old: null, new: id },
    ],
  );
  const next = applyChanges(original, diff.reverse());
  assert.deepEqual(next.entries, await tree(cwd, head));
  assert.deepEqual(
    applyChanges(next.entries, await changes(cwd, head, base)).entries,
    original,
  );
  const contents = [];
  for await (const group of blobs(cwd, [id, entries.get("empty")!, id])) {
    contents.push(...group);
  }
  assert.deepEqual(contents, [bytes, Buffer.alloc(0), bytes]);
  await assert.rejects(blobs(cwd, [base]).next(), /not a blob/);
  await assert.rejects(tree(cwd, "missing-revision"), /ls-tree/);
});

test("Ripple reuses analysis across repeated blobs, reordered paths and reversions", () => {
  const plan = analysisCache();
  const analyzed: string[] = [];
  function resolve(ids: string[]) {
    const { indices, missing } = plan(ids);
    for (const i of missing) {
      analyzed.push(ids[i]);
    }
    assert.deepEqual(
      indices.map((i) => analyzed[i]),
      ids,
    );
  }
  resolve(["a", "b", "a"]);
  resolve(["b", "c", "c"]);
  resolve(["b", "a"]);
  assert.equal(analyzed.length, 3);
});

test("package changes distinguish runtime readers, direct dependency changes and install permissions", () => {
  const config = { ignoredFields: ["distro"] };
  const before = {
    dependencies: { removed: "1", stable: "2" },
    overrides: { parent: { x: "1", y: "2" } },
  };
  const metadata = {
    ...before,
    description: "new",
    distro: true,
    scripts: { lint: "bun lint" },
    overrides: { parent: { y: "2", x: "1" } },
  };
  const impact = (after: object) =>
    dependencyImpact(config, {
      before: JSON.stringify(before),
      after: JSON.stringify(after),
    });
  const ignored = impact(metadata);
  assert.equal(ignored.packageJson, false);
  assert.deepEqual(ignored.packages, []);
  const changed = impact({
    ...metadata,
    dependencies: { stable: "2" },
    peerDependencies: { added: "1" },
    allowScripts: { "@scope/native@2": true },
  });
  assert.equal(changed.packageJson, true);
  assert.deepEqual(changed.packages, ["@scope/native", "added", "removed"]);
});

test("lockfile changes reach old and new dependents through cycles without following development dependencies", () => {
  const lock = (integrity: string, parent: string) =>
    JSON.stringify({
      packages: {
        "node_modules/a/node_modules/@scope/native": {
          version: "1",
          integrity,
        },
        "node_modules/a": {
          optionalDependencies: { "@scope/native": "1" },
          dependencies: { b: "1" },
        },
        "node_modules/b": { peerDependencies: { a: "1" } },
        "node_modules/old": {
          dependencies: parent === "old" ? { b: "1" } : {},
        },
        "node_modules/new": {
          dependencies: parent === "new" ? { b: "1" } : {},
        },
        "node_modules/unrelated": { devDependencies: { a: "1" } },
      },
    });
  const lockBefore = lock("first", "old");
  const lockAfter = lock("second", "new");
  const impact = dependencyImpact(
    {},
    { lockBefore, lockAfter, lockChanged: true },
  );
  assert.deepEqual(impact.packages, ["@scope/native", "a", "b", "new", "old"]);
  assert.deepEqual(
    dependencyImpact(
      {},
      { lockBefore, lockAfter: lock("first", "new"), lockChanged: true },
    ).packages,
    [],
  );
});

test("a changed transitive installation triggers the runner even with an unchanged lockfile", () => {
  const config = {
    modules: [],
    runEverything: { runner: ["runner.ts"] },
    runEveryIntegrationTest: {},
  };
  const files = new Map([
    ["runner.ts", `import 'server';`],
    [
      "package-lock.json",
      JSON.stringify({
        packages: { "node_modules/server": { dependencies: { addon: "1" } } },
      }),
    ],
  ]);
  const full = (manifest: object) => {
    files.set("package.json", JSON.stringify(manifest));
    return fullSuiteReason(
      config,
      new Set(["package.json"]),
      new Set(files.keys()),
      (file) => files.get(file)!,
    );
  };
  assert.equal(full({ dependencies: { addon: "1" } }), undefined);
  assert.ok(full({ allowScripts: { "addon@1": true } }));
});

test("Bun selects the full suite for lifecycle hooks and packages loaded through runner scripts", () => {
  const config = {
    modules: ["src/**/*.ts"],
    runEverything: { runner: ["test/main.ts"] },
    runEveryIntegrationTest: {},
    pathAliases: { "vs/": "src/vs/" },
    packages: {
      testScripts: ["install", "test-node"],
      toolchain: ["compiler"],
    },
  };
  const full = (manifest: object) => {
    const files = new Map([
      ["package.json", JSON.stringify(manifest)],
      ["test/main.ts", `import './helper.js';`],
      [
        "test/helper.ts",
        `import '@scope/runtime/sub'; import type { T } from 'types'; import { U } from 'implicit'; type Only = U; import 'vs/foo';`,
      ],
    ]);
    return fullSuiteReason(
      config,
      new Set(["package.json"]),
      new Set(files.keys()),
      (file) => files.get(file)!,
      {},
    );
  };
  assert.ok(full({ scripts: { postinstall: "new" } }));
  assert.ok(full({ scripts: { "pretest-node": "new" } }));
  assert.ok(full({ devDependencies: { compiler: "2" } }));
  assert.ok(full({ optionalDependencies: { "@scope/runtime": "2" } }));
  assert.equal(full({ dependencies: { implicit: "2" } }), undefined);
  assert.equal(
    full({
      scripts: { "prepretest-node": "new" },
      dependencies: { types: "2", vs: "2", "@scope/other": "2" },
    }),
    undefined,
  );
});

test("shared runner packages run all tests while integration dependencies stay scoped", () => {
  const scripts: RunnerScript[] = [
    {
      path: "unit.ts",
      scope: "all",
      group: "runner",
      imports: ["@org/shared/unit", "fs/promises", "node:net"],
    },
    {
      path: "helper.ts",
      loadedBy: "integration.ts",
      scope: "integration",
      group: "launcher",
      imports: ["@org/shared/api", "driver/sub"],
    },
  ];
  const select = (
    dependencies: Record<string, string>,
    changed: string[] = [],
  ) =>
    runnerImpact(
      {},
      dependencyImpact({}, { after: JSON.stringify({ dependencies }) }),
      scripts,
      new Set(changed),
    );
  const integration = select({ driver: "2", fs: "2", "node:net": "2" });
  assert.equal(integration.runAll, undefined);
  assert.ok(integration.runAllIntegration);
  const shared = select({ "@org/shared": "2" });
  assert.ok(shared.runAll);
  assert.equal(shared.runAllIntegration, undefined);
  assert.ok(select({}, ["helper.ts"]).runAllIntegration);
});

test("Ripple CLI rejects misspelled options and missing values before opening a repository", () => {
  assert.throws(
    () => dispatch(["plan", "--config"]),
    /^Error: --config needs a value\n/,
  );
  assert.throws(
    () => dispatch(["plan", "--base", "--head", "HEAD"]),
    /^Error: --base needs a value\n/,
  );
  assert.throws(
    () => dispatch(["plan", "--lists", "dir"]),
    /^Error: unknown option '--lists'\n/,
  );
  assert.throws(
    () => dispatch(["plan", "origin/main"]),
    /^Error: unexpected argument 'origin\/main'\n/,
  );
  assert.throws(
    () => dispatch(["constructor", "--config", "config.json"]),
    /^Error: usage: ripple /,
  );
});

test("Ripple CLI uses the first revision supplied and defaults the comparison to HEAD", () => {
  const result = dispatch([
    "plan",
    "--base",
    "main",
    "--config",
    "config.json",
    "--base",
    "later",
    "--out-dir",
    "test lists",
  ]);
  assert.deepEqual(result.operation, {
    Ok: { Plan: ["main", "HEAD", "test lists"] },
  });
  assert.deepEqual(dispatch(["why", "--config", "config.json"]).operation, {
    Err: "--test is required",
  });
});

test("Ripple affected expands only the triggered suite and keeps diagnostics out of the file list", () => {
  const input: PlanInput = {
    changedFiles: 3,
    changedDeclarations: 2,
    outDir: null,
    runAll: null,
    runAllIntegration: "runner",
    tests: [
      ["a.int.ts", "IntegrationTest", 1, true],
      ["b.test.ts", "UnitTest", 1, false],
      ["c.test.ts", "UnitTest", 1, true],
      ["d.int.ts", "IntegrationTest", 1, false],
    ],
  };
  const counts = { fileAll: 4, fileRuntime: 3, elapsedMs: 5 };
  const [files, diagnostic] = affectedReport(input, counts);
  assert.equal(files, "a.int.ts\nc.test.ts\nd.int.ts\n");
  assert.match(
    diagnostic,
    /3 test files \(file-level: 4, runtime file-level: 3\); run every integration test: runner/,
  );
  const [all, reason] = affectedReport(
    { ...input, runAll: "toolchain" },
    counts,
  );
  assert.equal(all, "a.int.ts\nb.test.ts\nc.test.ts\nd.int.ts\n");
  assert.match(reason, /run everything: toolchain/);
  assert.equal(
    affectedReport({ ...input, tests: [], runAllIntegration: null }, counts)[0],
    "",
  );
});

test("Ripple replaces stale lists, preserves weighted selection and appends only selected suites to the summary", (t) => {
  const outDir = mkdtempSync(join(tmpdir(), "ripple plan-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const unit = join(outDir, "unit.txt");
  const integration = join(outDir, "integration.txt");
  const output = join(outDir, "output");
  const summary = join(outDir, "summary");
  writeFileSync(output, "existing=true\n");
  writeFileSync(summary, "Earlier step\n");
  const input: PlanInput = {
    outDir,
    changedFiles: 1,
    changedDeclarations: 2,
    runAll: null,
    runAllIntegration: null,
    tests: [
      ["a.test.ts", "UnitTest", 0, true],
      ["b.test.ts", "UnitTest", 15, false],
      ["c.integration.ts", "IntegrationTest", 10, true],
    ],
  };
  preparePlan(input).write({});
  assert.equal(readFileSync(integration, "utf8"), "c.integration.ts\n");
  const plan = preparePlan({ ...input, runAllIntegration: "runner changed" });
  plan.write({ GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary });
  assert.equal(readFileSync(join(outDir, "plan.json"), "utf8"), plan.json);
  assert.equal(JSON.parse(plan.json).share, 0.0625);
  assert.match(plan.reason, /6\.2%/);
  assert.equal(readFileSync(unit, "utf8"), "a.test.ts\n");
  assert.equal(existsSync(integration), false);
  assert.equal(readFileSync(output, "utf8"), "existing=true\nselect=true\n");
  const report = readFileSync(summary, "utf8");
  assert.match(
    report,
    /^Earlier step\n[\s\S]*Selected 1 of 2 unit test files[\s\S]*`a.test.ts`/,
  );
  assert.doesNotMatch(report, /c\.integration\.ts/);
  preparePlan({ ...input, runAll: "toolchain" }).write({
    GITHUB_OUTPUT: output,
  });
  assert.equal(existsSync(unit), false);
  assert.match(readFileSync(output, "utf8"), /select=false\n$/);
});

test("Ripple fails on a missing Actions output after writing the plan and before appending the summary", (t) => {
  const outDir = mkdtempSync(join(tmpdir(), "ripple output-"));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  const summary = join(outDir, "summary");
  writeFileSync(summary, "unchanged");
  const plan = preparePlan({
    outDir,
    changedFiles: 0,
    changedDeclarations: 0,
    runAll: null,
    runAllIntegration: null,
    tests: [],
  });
  assert.throws(
    () =>
      plan.write({
        GITHUB_OUTPUT: join(outDir, "missing"),
        GITHUB_STEP_SUMMARY: summary,
      }),
    { code: "ENOENT" },
  );
  assert.match(
    readFileSync(join(outDir, "plan.json"), "utf8"),
    /"share":0\.0,/,
  );
  assert.equal(readFileSync(summary, "utf8"), "unchanged");
});

test("Ripple rejects duplicate schema fields but uses the last valid value of a repeated trigger", () => {
  assert.throws(
    () =>
      parseConfig(
        String.raw`{"modules": [], "mod\u0075les" /* duplicate */ : []}`,
      ),
    /duplicate field `modules`/,
  );
  assert.throws(
    () => parseConfig('{"modules": [], "tests": {"unit": [], "unit": []}}'),
    /duplicate field `unit`/,
  );
  assert.throws(
    () =>
      parseConfig(
        '{"modules": [], "runEverything": {"runner": false, "runner": []}}',
      ),
    /runEverything.runner/,
  );
  const config = parseConfig(`{
		"modules": [],
		"runEverything": {"runner": ["old/**"], "runner": ["new/**"],},
	}`);
  const full = (path: string) =>
    fullSuiteReason(config, new Set([path]), new Set(), () => "");
  assert.equal(full("old/main.js"), undefined);
  assert.equal(full("new/main.js"), "runner (new/main.js)");
});

test("Ripple validates the full configuration before planning tests", () => {
  assert.throws(() => parseConfig("{}"), /missing field `modules`/);
  assert.throws(
    () => parseConfig('{"modules": [], "packages": {"testScript": []}}'),
    /unknown field `testScript`/,
  );
  assert.throws(
    () => parseConfig('{"modules": [], "pure": {"functions": [null]}}'),
    /pure.functions/,
  );
  for (const input of [
    `{'modules': []}`,
    '{"modules": []} {}',
    '{"modules": [',
    String.raw`{"modules": ["\x61"]}`,
  ]) {
    assert.throws(() => parseConfig(input), SyntaxError);
  }
});

test("Ripple checks exclusions per trigger and orders overlapping reasons by UTF-8 bytes", () => {
  const config = {
    modules: [],
    runEverything: {
      "\u{1f600}": ["test/**"],
      "\ue000": ["test/**", "!test/fixtures/**"],
    },
  };
  const full = (path: string) =>
    fullSuiteReason(config, new Set([path]), new Set(), () => "");
  assert.equal(full("test/main.ts"), "\ue000 (test/main.ts)");
  assert.equal(
    full("test/fixtures/mock.ts"),
    "\u{1f600} (test/fixtures/mock.ts)",
  );
});

test("Ripple rejects malformed exclusions before an early full-suite decision", () => {
  for (const pattern of [
    "!test/[",
    "!test/[z-a]",
    "!test/{a,b",
    "!test/}",
    "!test/\\",
  ]) {
    const config = {
      modules: [],
      runEverything: { runner: ["test/**"] },
      runEveryIntegrationTest: { other: [pattern] },
    };
    assert.throws(
      () =>
        fullSuiteReason(config, new Set(["test/main.ts"]), new Set(), () => ""),
      /invalid glob pattern/,
    );
  }
});

test("full-suite checks follow runner dependencies without treating type-only or excluded scripts as runtime inputs", () => {
  const config = {
    modules: ["src/**/*.ts"],
    runEverything: { runner: ["test/**", "!test/fixtures/**"] },
    runEveryIntegrationTest: { integration: ["integration.ts"] },
  };
  const files = new Map([
    [
      "test/main.ts",
      `import '../tools/entry.js'; import type { T } from '../tools/types.js';`,
    ],
    [
      "tools/entry.ts",
      `export * from './lib.mjs'; import '../test/fixtures/mock.ts'; import './nested/'; import './shadow.js';`,
    ],
    ["tools/lib.mts", `import './entry.js';`],
    ["tools/nested/index.ts", ""],
    ["tools/shadow.tsx", ""],
    ["tools/shadow.js", ""],
    ["tools/types.ts", "export interface T {}"],
    ["test/fixtures/mock.ts", ""],
    ["integration.ts", ""],
    ["src/main.ts", "export const value = 1;"],
  ]);
  const full = (file: string) =>
    fullSuiteReason(config, new Set([file]), new Set(files.keys()), (name) =>
      files.get(name)!,
    );
  assert.ok(full("test/deleted.ts"));
  assert.ok(full("tools/lib.mts"));
  assert.ok(full("tools/nested/index.ts"));
  assert.equal(full("tools/shadow.js"), undefined);
  files.delete("tools/shadow.tsx");
  assert.ok(full("tools/shadow.js"));
  assert.equal(full("tools/types.ts"), undefined);
  assert.equal(full("test/fixtures/mock.ts"), undefined);
  assert.equal(full("integration.ts"), undefined);
  files.set("src/main.ts", "export const value = ");
  assert.ok(full("tools/types.ts"));
});

test("suite selection distinguishes empty integration lists from full runs and shards after mandatory tests are added", () => {
  const scope = { build: "false", extensions: "true", extensionSuites: "git" };
  const unit = Array.from({ length: 295 }, (_, i) => `src/test/${i}.test.ts`);
  const plan = { select: true, unit, integration: { select: true, files: [] } };
  const selected = selectSuites(scope, plan);
  assert.equal(selected.unit?.length, 300);
  assert.ok(selected.suites.includes("electron-2-2"));
  assert.ok(!selected.suites.includes("integration"));
  assert.ok(selected.suites.includes("extensions"));
  assert.equal(selected.extensions, false);
  plan.integration.select = false;
  assert.ok(selectSuites(scope, plan).suites.includes("integration"));
  const full = selectSuites(scope);
  assert.ok(full.suites.includes("electron-6-6"));
  assert.ok(full.suites.includes("integration"));
  assert.ok(full.extensions);
  assert.equal(full.unit, undefined);
});

test("Electron shards cover each file once regardless of discovery order and separate slow files", () => {
  const files = ["slow", "new", "fast", "slowest", "empty", "another"];
  const timings = { slow: 900, slowest: 1000, fast: 50, empty: 0 };
  for (const count of [1, 2, 4, 6]) {
    const shards = Array.from({ length: count }, (_, i) => [
      ...selectShard(
        i % 2 ? files.toReversed() : files,
        `${i + 1}/${count}`,
        timings,
      ),
    ]);
    assert.deepEqual(shards.flat().sort(), files.toSorted());
    if (count > 1) {
      assert.ok(
        shards.every(
          (shard) =>
            shard.length &&
            !(shard.includes("slow") && shard.includes("slowest")),
        ),
      );
    }
  }
  assert.throws(() => selectShard(files, "3/2", timings));
  const shared = new Set(["slowest"]);
  const shards = ["1/2", "2/2"].map((shard) => [
    ...selectShard(files, shard, timings, shared),
  ]);
  assert.ok(shards.every((shard) => shard.includes("slowest")));
  assert.deepEqual(shards.flat().sort(), [...files, "slowest"].sort());
});

test("each lockfile invalidates only its own install while shared native build changes invalidate all", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ci-keys-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd });
  git("init", "-q");
  mkdirSync(join(cwd, "build/npm"), { recursive: true });
  mkdirSync(join(cwd, "build/runtimes"));
  writeFileSync(join(cwd, "package.json"), '{"packageManager":"bun@1.5.0"}');
  git("add", "package.json");
  const keys = () =>
    Object.fromEntries(
      execFileSync(
        process.execPath,
        [join(import.meta.dirname, "installKey.ts")],
        { cwd, encoding: "utf8" },
      )
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
  const changed = (file: string, contents = "changed") => {
    const before = keys();
    writeFileSync(join(cwd, file), contents);
    git("add", file);
    const after = keys();
    return Object.keys(before)
      .filter((name) => before[name] !== after[name])
      .sort();
  };
  assert.deepEqual(changed("bun.lock"), ["root"]);
  assert.deepEqual(changed("build/bun.lock"), ["build"]);
  assert.deepEqual(changed("build/runtimes/bun.lock"), ["runtimes"]);
  const manifest = (scripts: Record<string, string>) =>
    JSON.stringify({ packageManager: "bun@1.5.0", scripts });
  assert.deepEqual(
    changed("package.json", manifest({ task: "bun build/tasks.ts" })),
    [],
  );
  const postinstall = "bun build/npm/postinstall.ts";
  assert.deepEqual(
    changed(
      "package.json",
      manifest({ postinstall, hygiene: "bun run task hygiene" }),
    ),
    ["root"],
  );
  assert.deepEqual(
    changed(
      "package.json",
      manifest({
        postinstall,
        hygiene: "node build/ci/hygiene.ts",
        "core-ci": "node build/ci/core.ts",
      }),
    ),
    [],
  );
  assert.deepEqual(
    changed("package.json", manifest({ postinstall: "bun run task" })),
    ["root"],
  );
  assert.deepEqual(
    changed(
      "package.json",
      manifest({ postinstall: "bun run task", task: "bun build/tasks.ts" }),
    ),
    ["root"],
  );
  mkdirSync(join(cwd, ".github/actions/prepare-linux"), { recursive: true });
  assert.deepEqual(changed(".github/actions/prepare-linux/action.yml"), []);
  assert.deepEqual(changed("build/npm/update-localization-extension.ts"), []);
  assert.deepEqual(changed("build/npm/postinstall.ts"), [
    "build",
    "root",
    "runtimes",
  ]);
});
