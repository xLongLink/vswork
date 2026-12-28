/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "node:path";
import { readFileSync } from "node:fs";
import { BuildFile as File } from "./buildFiles.ts";
import { createGlobFilter } from "./glob.ts";
import { mapStreamSync } from "./streams.ts";

export function matchesFile(pattern: string | string[], dot = false) {
  const match = createGlobFilter(
    typeof pattern === "string" ? [pattern] : pattern,
    dot,
  );
  return (file: File) => {
    const relative = path.relative(file.cwd, file.path);
    return match(
      (relative.startsWith(`..${path.sep}`) ? file.path : relative).replaceAll(
        "\\",
        "/",
      ),
    );
  };
}

export function filter(
  pattern: string | string[],
  options?: { dot?: boolean },
) {
  const matches = matchesFile(pattern, options?.dot);
  return mapStreamSync<File, File | undefined>((file) =>
    matches(file) ? file : undefined,
  );
}

interface FileName {
  dirname: string;
  basename: string;
  extname: string;
}

export function rename(update: string | ((name: FileName) => void)) {
  return mapStreamSync<File, File>((file) => {
    if (typeof update === "string") {
      file.path = path.join(file.base, update);
    } else {
      const { dir, name, ext } = path.parse(file.relative);
      const target = { dirname: dir || ".", basename: name, extname: ext };
      update(target);
      file.path = path.join(
        file.base,
        target.dirname,
        target.basename + target.extname,
      );
    }
    return file;
  });
}

export function replace(token: string, value: string) {
  return mapStreamSync<File, File>((file) => {
    if (file.contents.includes(token))
      file.contents = Buffer.from(
        file.contents.toString().replaceAll(token, () => value),
      );
    return file;
  });
}

type Manifest = Record<string, unknown>;

export function readManifest(filename: string, update: Manifest) {
  const source = readFileSync(filename, "utf8");
  const json = { ...(JSON.parse(source) as Manifest), ...update };
  const indent = source.match(/\n([ \t]+)"/)?.[1] ?? "  ";
  const contents = Buffer.from(JSON.stringify(json, null, indent));
  return new File({ path: filename, base: path.dirname(filename), contents });
}
