/* SPDX-License-Identifier: MIT */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { selectSuites } from "./scope.ts";

test("documentation and workflow edits skip runtime tests but still request workflow validation", () => {
  const scope = selectSuites(["README.md", ".github/workflows/release.yml"]);
  assert.ok(scope.lightweight && scope.workflows);
  assert.equal(scope.suites.length, 0);
  assert.ok(!scope.extensions);
});

test("source and test edits run both unit environments and include integration tests where present", () => {
  const agents = selectSuites(["src/agents/src/common/example.ts"]);
  assert.ok(
    agents.suites.includes("node") && agents.suites.includes("electron"),
  );
  assert.ok(!agents.suites.includes("integration"));
  const mixed = selectSuites([
    "src/agents/src/common/example.ts",
    "src/editor/tests/browser/deleted.test.ts",
    "src/editor/src/index.ts",
  ]);
  assert.equal(mixed.directories, "src/agents/tests src/editor/tests");
  assert.ok(mixed.suites.includes("integration"));
  assert.ok(!mixed.extensions);
});

test("shared changes override component filters and run the same suites as a release", () => {
  const release = selectSuites([]);
  assert.ok(
    release.extensions && release.artcraft && release.suites.includes("build"),
  );
  for (const shared of [
    "bun.lock",
    "build/config/tsconfig.json",
    "src/core/src/index.ts",
    "src/unknown/file.ts",
  ]) {
    assert.deepEqual(
      selectSuites(["src/editor/src/index.ts", shared]),
      release,
    );
  }
});

test("extensions, CLI and web changes use their own runners", () => {
  const scope = selectSuites([
    "src/extensions/git/package.json",
    "src/cli/src/main.rs",
    "src/web/src/workbench/workbench.ts",
  ]);
  assert.ok(
    scope.extensions &&
      scope.suites.includes("cli") &&
      scope.suites.includes("web"),
  );
  assert.ok(!scope.suites.includes("electron"));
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
  mkdirSync(join(cwd, "src/extensions/build"), { recursive: true });
  assert.deepEqual(
    changed("src/extensions/build/update-localization-extension.mts"),
    [],
  );
  assert.deepEqual(changed("build/npm/postinstall.ts"), [
    "build",
    "root",
    "runtimes",
  ]);
});
