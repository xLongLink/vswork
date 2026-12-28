/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from "bun";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  renameSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { getGitCommitDate } from "./lib/date.ts";
import { moduleRoots } from "./shared/layout.ts";
import { applyIncrementalClientChanges } from "./shared/transpile.ts";
import {
  collectSnapshot,
  createBuildFastState,
  createBuildPlan,
  readState,
  discoverChanges,
} from "./shared/incremental.ts";

const API_PROPOSALS_OUTPUT =
  "src/platform/src/extensions/common/extensionsApiProposals.ts";
const EXTENSION_POINTS_OUTPUT =
  "src/workbench/src/services/extensions/common/extensionPoints.json";
const EXTENSION_BUILD_ARGS = ["src/extensions/build/compile.mts", "transpile"];
const CLIENT_BUILD_ARGS = ["build/shared/index.ts"];

export async function runBuildFast(
  root: string,
  force: boolean,
  clientOnly = false,
) {
  const dir = path.join(root, ".build/build-fast");
  mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, "lock");
  acquireLock(lock);
  try {
    await build(root, path.join(dir, "state.json"), force, clientOnly);
  } finally {
    rmSync(lock, { force: true });
  }
}

async function build(
  root: string,
  statePath: string,
  force: boolean,
  clientOnly: boolean,
) {
  const start = Date.now();
  const environment = `platform=${process.platform};arch=${process.arch};bun=${Bun.version}`;
  const saved = await readState(statePath);
  const { snapshot, changes } = await discoverChanges(
    root,
    saved.state,
    clientOnly,
  );
  const plan = createBuildPlan(
    snapshot ? saved : { state: undefined, reason: "Git discovery failed" },
    environment,
    changes,
    outputStatus(root),
    force,
    clientOnly,
  );
  console.log(`[build] discovery: ${Date.now() - start}ms (${plan.reason})`);
  console.log(`[build] client=${plan.client}, extensions=${plan.extensions}`);

  const work = plan.client !== "skip" || plan.extensions !== "skip";
  if (
    !work &&
    snapshot &&
    saved.state?.client?.head === snapshot.head &&
    (clientOnly || saved.state.extensions?.head === snapshot.head)
  )
    return;

  if (work) rmSync(statePath, { force: true });
  const { tasks, clientChangedPaths, generatedFiles } =
    createBuildFastPrerequisites(plan.client === "full", plan.changedPaths);
  if (tasks.length) {
    await runCommand(
      root,
      ["build/lib/prepareClient.ts", ...tasks],
      "prerequisites",
    );
    if (snapshot && generatedFiles.length) {
      const generated = await collectSnapshot(root, generatedFiles);
      for (const file of generatedFiles) delete snapshot.dirty[file];
      Object.assign(snapshot.dirty, generated.dirty);
    }
  }

  const builds: Promise<void>[] = [];
  if (plan.client === "full") {
    builds.push(runCommand(root, CLIENT_BUILD_ARGS, "client"));
  } else if (plan.client === "incremental") {
    builds.push(
      runTimed("client", () =>
        applyIncrementalClientChanges(root, "out", clientChangedPaths),
      ),
    );
  }
  if (plan.extensions !== "skip") {
    const args = plan.selectedExtensions
      ? [
          ...EXTENSION_BUILD_ARGS,
          "--extensions",
          plan.selectedExtensions.join(","),
        ]
      : EXTENSION_BUILD_ARGS;
    builds.push(runCommand(root, args, "extensions"));
  }
  await waitForTasks(builds);

  const outputs = outputStatus(root);
  if (!outputs.client)
    throw new Error(
      "Client build completed without producing out/main.js or workspace outputs.",
    );
  if (!clientOnly && !outputs.extensions)
    throw new Error(
      "Extension build completed without producing the expected configuration-editing output.",
    );
  if (!snapshot) return;
  if (saved.state?.client?.head !== snapshot.head) {
    writeFileSync(path.join(root, "out/date"), getGitCommitDate());
  }
  // Save the inputs seen before compilation so concurrent edits remain pending.
  const state = createBuildFastState(
    saved.state,
    environment,
    snapshot,
    clientOnly,
  );
  const temp = `${statePath}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(state));
  renameSync(temp, statePath);
}

function outputStatus(root: string) {
  const exists = (file: string) => existsSync(path.join(root, file));
  return {
    client:
      exists("out/main.js") &&
      [...moduleRoots.keys()].every(
        (name) =>
          exists(`src/${name}/dist`) || !exists(`src/${name}/package.json`),
      ),
    extensions: exists(
      "src/extensions/configuration-editing/out/configurationEditingMain.js",
    ),
  };
}

function acquireLock(lock: string) {
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const owner = Number(readFileSync(lock, "utf8"));
  const stale = new Error(
    `A stale build lock exists at ${lock}. Remove it after confirming no build is running.`,
  );
  if (Number.isSafeInteger(owner) && owner > 0) {
    try {
      process.kill(owner, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      throw stale;
    }
    throw new Error(
      `Another build-fast process is already running (PID ${owner}).`,
    );
  }
  if (Date.now() - statSync(lock).mtimeMs < 30_000) {
    throw new Error("Another build-fast process is acquiring the build lock.");
  }
  throw stale;
}

const generators = {
  "compile-api-proposal-names": API_PROPOSALS_OUTPUT,
  "compile-extension-point-names": EXTENSION_POINTS_OUTPUT,
};

export function createBuildFastPrerequisites(
  fullBuild: boolean,
  changedPaths: readonly string[],
) {
  const paths = new Set(changedPaths);
  if (changedPaths.some((file) => file.startsWith("src/vscode-dts/"))) {
    paths.add(API_PROPOSALS_OUTPUT);
  }
  const tasks = fullBuild ? ["copy-codicons"] : [];
  const generatedFiles = [];
  for (const [task, output] of Object.entries(generators)) {
    if (fullBuild || paths.has(output)) {
      tasks.push(task);
      generatedFiles.push(output);
    }
  }
  return { tasks, clientChangedPaths: [...paths], generatedFiles };
}

async function runCommand(
  cwd: string,
  args: readonly string[],
  label: string,
): Promise<void> {
  return runTimed(label, async () => {
    const code = await spawn([process.execPath, ...args], {
      cwd,
      stdio: ["inherit", "inherit", "inherit"],
    }).exited;
    if (code !== 0) {
      throw new Error(`${label} build failed with exit code ${code}`);
    }
  });
}

async function waitForTasks(tasks: readonly Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(tasks);
  const failure = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failure) {
    throw failure.reason;
  }
}

async function runTimed(
  label: string,
  task: () => Promise<void>,
): Promise<void> {
  const start = Date.now();
  await task();
  console.log(`[build] ${label}: ${Date.now() - start}ms`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      force: { type: "boolean" },
      "client-only": { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log("bun run build [--client-only] [--force]");
  } else {
    const start = Date.now();
    await runBuildFast(
      path.dirname(import.meta.dirname),
      !!values.force,
      values["client-only"],
    );
    console.log(`[build] total: ${Date.now() - start}ms`);
  }
}
