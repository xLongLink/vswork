/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from "bun";
import path from "node:path";

import { gt, valid } from "../../src/core/src/common/semver/semver.js";

const root = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "..", ".."),
);

async function latestVersion(name: string): Promise<string> {
  const versions: unknown = await $`bun info ${name} versions --json`
    .cwd(root)
    .json();
  let latest: string | undefined;
  for (const version of Array.isArray(versions) ? versions : [versions]) {
    if (
      typeof version === "string" &&
      valid(version) &&
      (!latest || gt(version, latest))
    ) {
      latest = version;
    }
  }
  if (!latest) {
    throw new Error(`No published versions for ${name}`);
  }
  return `^${latest}`;
}

const projects = await Promise.all(
  [".", "build/runtimes/server", "build/runtimes/web"].map(async (dir) => {
    const cwd = path.resolve(root, dir);
    const { dependencies }: { dependencies: Record<string, string> } =
      await Bun.file(path.join(cwd, "package.json")).json();
    const names = Object.keys(dependencies).filter((name) =>
      /^@xterm\/[\w-]+$/.test(name),
    );
    return { cwd, dependencies, names };
  }),
);

const names = new Set(projects.flatMap((project) => project.names));
const versions = new Map(
  await Promise.all(
    [...names].map(async (name) => [name, await latestVersion(name)] as const),
  ),
);
for (const project of projects) {
  const updates = project.names
    .filter((name) => project.dependencies[name] !== versions.get(name))
    .map((name) => `${name}@${versions.get(name)}`);
  if (updates.length) {
    console.log(`${project.cwd}: updating ${updates.join(", ")}`);

    await $`bun add ${updates}`.cwd(project.cwd);
  }
}
