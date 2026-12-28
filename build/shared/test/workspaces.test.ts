/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { moduleRoots, runtimePath } from "../layout.ts";
import { clientFiles } from "../transpile.ts";

const root = path.resolve(import.meta.dirname, "../../..");
const src = path.join(root, "src");

test("components can build from declared dependencies without a production cycle", () => {
  const manifests = new Map<
    string,
    {
      dependencies: Record<string, string>;
      devDependencies?: Record<string, string>;
    }
  >();
  const stack = new Set<string>();
  function visit(name: string) {
    assert.ok(
      !stack.has(name),
      `Workspace cycle: ${[...stack, name].join(" → ")}`,
    );
    if (manifests.has(name)) {
      return;
    }
    assert.ok(moduleRoots.has(name), `Missing runtime path for ${name}`);
    const pkg = JSON.parse(
      readFileSync(path.join(src, name, "package.json"), "utf8"),
    );
    manifests.set(name, pkg);
    stack.add(name);
    for (const id of Object.keys(pkg.dependencies)) {
      if (id.startsWith("@vswork/")) {
        visit(id.slice("@vswork/".length));
      }
    }
    stack.delete(name);
  }
  for (const name of moduleRoots.keys()) {
    visit(name);
  }

  const scanner = new Bun.Transpiler({ loader: "ts" });
  const outputs = new Map<string, string>();
  for (const file of clientFiles([], src).sources) {
    const source = path.relative(src, file).replaceAll("\\", "/");
    const output = runtimePath(source);
    assert.ok(
      !outputs.has(output),
      `Both ${outputs.get(output)} and ${source} emit ${output}`,
    );
    outputs.set(output, source);
    const [name] = source.split("/");
    const pkg = manifests.get(name)!;
    for (const { path: id } of scanner.scanImports(
      readFileSync(file, "utf8"),
    )) {
      if (id.startsWith("@vswork/")) {
        const dependency = id.split("/").slice(0, 2).join("/");
        const version =
          pkg.dependencies[dependency] ??
          (source.startsWith(`${name}/tests/`)
            ? pkg.devDependencies?.[dependency]
            : undefined);
        assert.equal(
          version,
          "workspace:*",
          `${source} imports undeclared ${dependency}`,
        );
      } else if (id.startsWith(".")) {
        const target = path.posix.join(path.posix.dirname(source), id);
        assert.ok(
          !moduleRoots.has(target.split("/")[0]) ||
            target.startsWith(`${name}/`),
          `${source} reaches across packages via ${id}`,
        );
      }
    }
  }
});
