/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { posix } from "node:path";

// These module IDs are also used by the worker loader, localization and extension host.
export const moduleRoots = new Map([
  ["core", "vs/base"],
  ["platform", "vs/platform"],
  ["agents", "vs/platform/agentHost"],
  ["editor", "vs/editor"],
  ["workbench", "vs/workbench"],
  ["sessions", "vs/sessions"],
  ["desktop", "vs/code"],
  ["web", "vs/code/browser"],
  ["server", "vs/server"],
]);

export function workspacePath(id: string): string {
  return id.replace(
    /^@vswork\/([^/]+)\/(tests\/)?/,
    (_, name, tests) => `${name}/${tests ?? "src/"}`,
  );
}

export function runtimePath(source: string): string {
  const match = /^([^/]+)\/(src|tests)\/(.+)$/.exec(source);
  if (!match) {
    return source;
  }
  const [, name, tree, file] = match;
  const root = moduleRoots.get(name);
  if (!root) {
    return source;
  }
  if (tree === "tests") {
    // Runners and fixture URLs use test/ immediately before the environment.
    const layer =
      /(?:^|\/)(?:browser|common|node|electron-[^/]+|worker)\//.exec(file);
    const offset = layer && layer.index > 0 ? layer.index + 1 : 0;
    return `${root}/${file.slice(0, offset)}test/${file.slice(offset)}`;
  }
  if (
    /^(?:bootstrap-[^/]+|main|mainImpl|cli|server-main|server-cli)\.[jt]s$/.test(
      file,
    )
  ) {
    return file;
  }
  if (/^(?:nls|amdX|monaco\.d)\.[jt]s$/.test(file)) {
    return `vs/${file}`;
  }
  return `${root}/${file}`;
}

export function linkModules(source: string, code: string): string {
  const output = runtimePath(source);
  const base = posix.dirname(output);
  return code.replace(
    /(\bfrom\s*|\bimport\s*(?:\(\s*)?|\bmodule\s+)(['"])(@vswork\/[^'"\n]+|\.[^'"\n]+)\2/g,
    (whole, prefix, quote, id: string) => {
      const target = id.startsWith(".")
        ? posix.join(posix.dirname(source), id)
        : workspacePath(id);
      const linked = target.startsWith("extensions/")
        ? `../src/${target}`
        : runtimePath(target);
      if (target === linked || posix.join(base, id) === linked) {
        return whole;
      }
      const relative = posix.relative(base, linked);
      return (
        prefix +
        quote +
        (relative.startsWith(".") ? relative : "./" + relative) +
        quote
      );
    },
  );
}
