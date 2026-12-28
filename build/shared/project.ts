/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from "bun";
import { globSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { copyCodicons } from "../lib/prepareClient.ts";
import { buildComponents } from "./index.ts";
import { moduleRoots } from "./layout.ts";
import type { BuildTarget } from "../bundle/targets.ts";

const root = path.resolve(import.meta.dirname, "../..");

async function test(component: string, args: string[], ci = false) {
  const files = globSync(
    `src/${component}/tests/**/*.{test,integrationTest}.ts`,
    {
      cwd: root,
    },
  );
  if (!files.some((file) => file.endsWith(".test.ts"))) {
    throw new Error(`No tests found for ${component}`);
  }
  const list = path.join(root, ".build/test-plan", `${component}.txt`);
  await Bun.write(list, files.join("\n"));
  await $`bun test/unit/node/index.ts --runList ${list} ${args}`.cwd(root);
  if (!ci) return;
  await $`bun run test:electron --runList ${list} ${args}`.cwd(root);
  if (files.some((file) => file.endsWith(".integrationTest.ts"))) {
    await $`bun run test:integration --only-node-tests --runList ${list}`.cwd(
      root,
    );
  }
}

export async function runProject(
  directory: string,
  commands: Record<string, (args: string[]) => Promise<unknown>> = {},
) {
  const component = path.basename(path.dirname(directory));
  if (
    !moduleRoots.has(component) ||
    directory !== path.join(root, "src", component, "build")
  ) {
    throw new Error(`Unknown project directory: ${directory}`);
  }
  const [command = "build", ...args] = process.argv.slice(2);
  if (Object.hasOwn(commands, command)) {
    await commands[command](args);
    return;
  }
  if (command === "ci") {
    await $`bun run check`.cwd(path.dirname(directory));
    // Electron loads the application bootstrap as well as the selected tests.
    await $`bun run transpile-client`.cwd(root);
    return test(component, args, true);
  }
  if (command === "clean") {
    await rm(path.join(root, "src", component, "dist"), {
      recursive: true,
      force: true,
    });
    return;
  }
  if (!["build", "assemble", "test"].includes(command)) {
    throw new Error(`Unknown ${component} command: ${command}`);
  }
  copyCodicons(root);
  await buildComponents(
    [component],
    command === "build" ? undefined : "out",
    command === "test",
    root,
  );
  if (command === "test") {
    await test(component, args);
  }
}

export async function bundle(target: BuildTarget, args: string[]) {
  await $`bun build/bundle/index.ts ${target} ${args}`.cwd(root);
}

export async function packageTask(
  name: string,
  register: () => Promise<unknown>,
) {
  // Packaging streams resolve their input globs relative to the repository.
  process.chdir(root);
  const task = await import("../lib/task.ts");
  await register();
  if (name === "--list") {
    console.log([...task.names()].sort().join("\n"));
    return;
  }
  await task.run(name);
}
