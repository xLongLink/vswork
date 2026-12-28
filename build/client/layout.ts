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

export function runtimePath(source: string): string {
  const match = /^([^/]+)\/src\/(.+)$/.exec(source);
  if (!match) {
    return source;
  }
  const [, name, file] = match;
  const root = moduleRoots.get(name);
  if (!root) {
    return source;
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
        : id.replace(/^@vswork\/([^/]+)\//, "$1/src/");
      const linked = runtimePath(target);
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
