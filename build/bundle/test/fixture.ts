/* SPDX-License-Identifier: MIT */
import * as fs from "node:fs";
import path from "node:path";
import { linkModules, runtimePath } from "../../shared/layout.ts";
import { clientFiles } from "../../shared/transpile.ts";

export function stageSources(
  target: "bundle-test" | "resource-test" | "standalone-test",
) {
  const cwd = path.resolve(import.meta.dirname, "../../../src");
  const root = path.resolve(cwd, "..", `out-src-${target}`);
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({ extends: "../build/config/tsconfig.json" }),
  );
  const { sources, resources } = clientFiles(["*/tests/**"], cwd);
  for (const file of [...sources, ...resources]) {
    const source = path.relative(cwd, file).replaceAll("\\", "/");
    const destination = path.join(root, runtimePath(source));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (file.endsWith(".ts")) {
      fs.writeFileSync(
        destination,
        linkModules(source, fs.readFileSync(file, "utf8")),
      );
    } else {
      fs.copyFileSync(file, destination);
    }
  }
  return root;
}
