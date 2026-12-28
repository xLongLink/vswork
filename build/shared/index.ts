/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { getGitCommitDate } from "../lib/date.ts";
import { watchBuild } from "../lib/watchBuild.ts";
import { moduleRoots, runtimePath } from "./layout.ts";
import {
  applyIncrementalClientChanges,
  clientFiles,
  copyFile,
  getOutputRelativePath,
  mapWithConcurrency,
  MAX_CONCURRENT_FILE_OPERATIONS,
  transpileFiles,
  workspaceOutput,
} from "./transpile.ts";

async function dependencies(
  root: string,
  components: string[],
  tests: boolean,
) {
  const built = new Set<string>();
  const visiting = new Set<string>();
  const queue = new Set(components);
  async function visit(name: string) {
    if (built.has(name)) {
      return;
    }
    if (!moduleRoots.has(name) || visiting.has(name)) {
      throw new Error(
        `Invalid workspace dependency: ${[...visiting, name].join(" → ")}`,
      );
    }
    visiting.add(name);
    const workspace = path.join(root, name);
    const pkg = JSON.parse(
      await readFile(path.join(workspace, "package.json"), "utf8"),
    );
    for (const id of Object.keys(pkg.dependencies)) {
      if (id.startsWith("@vswork/")) {
        await visit(id.slice("@vswork/".length));
      }
    }
    visiting.delete(name);
    built.add(name);
    if (tests) {
      for (const id of Object.keys(pkg.devDependencies ?? {})) {
        if (id.startsWith("@vswork/") && id !== "@vswork/build") {
          queue.add(id.slice("@vswork/".length));
        }
      }
    }
  }
  for (const name of queue) {
    await visit(name);
  }
  return [...built];
}

export async function buildComponents(
  components: string[],
  {
    outDir,
    tests = false,
    repoRoot = process.cwd(),
    compile = false,
  }: {
    outDir?: string;
    tests?: boolean;
    repoRoot?: string;
    compile?: boolean;
  } = {},
) {
  const root = path.join(repoRoot, "src");
  const names = await dependencies(root, components, tests);
  const { sources, resources } = clientFiles(
    [
      ...(tests ? [] : ["*/tests/**"]),
      ...(compile ? ["**/*.d.ts", "**/*.tsbuildinfo"] : []),
    ],
    root,
    names,
    !!outDir,
  );
  await Promise.all(
    names.map((name) =>
      rm(path.join(root, name, "dist"), { recursive: true, force: true }),
    ),
  );
  const assembly = new Map<string, string>();
  function destination(source: string) {
    const dist = workspaceOutput(source);
    if (!dist) {
      if (!outDir) {
        throw new Error(`No workspace output for ${source}`);
      }
      return path.resolve(repoRoot, outDir, runtimePath(source));
    }
    const file = path.join(repoRoot, dist);
    if (outDir) {
      assembly.set(file, path.resolve(repoRoot, outDir, runtimePath(source)));
    }
    return file;
  }
  await transpileFiles(root, destination, sources, compile);
  await mapWithConcurrency(
    resources,
    MAX_CONCURRENT_FILE_OPERATIONS,
    (file) => {
      const source = path.relative(root, file).replaceAll("\\", "/");
      return copyFile(
        file,
        destination(getOutputRelativePath(source)),
        compile,
      );
    },
  );
  await mapWithConcurrency(
    [...assembly],
    MAX_CONCURRENT_FILE_OPERATIONS,
    ([source, target]) => copyFile(source, target),
  );
}

export async function transpileClient(outDir: string, excludeTests = false) {
  const start = Date.now();
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "date"), getGitCommitDate());
  await buildComponents([...moduleRoots.keys()], {
    outDir,
    tests: !excludeTests,
  });
  console.log(`[client] src → ${outDir} in ${Date.now() - start}ms`);
}

async function watch() {
  const root = process.cwd();
  console.log("Starting transpilation...");
  await rm("out", { recursive: true, force: true });
  await mkdir("out", { recursive: true });
  await watchBuild(path.join(root, "src"), async (changes) => {
    const start = Date.now();
    try {
      if (changes.length) {
        console.log("Starting transpilation...");
        await applyIncrementalClientChanges(
          root,
          "out",
          changes.map((file) =>
            path.relative(root, file).split(path.sep).join("/"),
          ),
        );
      } else {
        await buildComponents([...moduleRoots.keys()], {
          outDir: "out",
          tests: true,
        });
      }
      console.log(
        `Finished transpilation with 0 errors after ${Date.now() - start} ms`,
      );
    } catch (error) {
      console.log(
        `Finished transpilation with 1 errors after ${Date.now() - start} ms`,
      );
      throw error;
    }
  });
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      watch: { type: "boolean" },
      "exclude-tests": { type: "boolean" },
    },
  });
  if (values.watch) {
    await watch();
  } else {
    await transpileClient("out", values["exclude-tests"]);
  }
}
