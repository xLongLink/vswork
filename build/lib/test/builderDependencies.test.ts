/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { BuildFile } from "../buildFiles.ts";
import { createTypeScriptBuilder } from "../tsb/builder.ts";

test("incremental builds recheck consumers of imports and triple-slash references after signature changes", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "builder-dependencies-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sources = {
    "global.ts":
      "export {}; declare global { interface Settings { value: number } }",
    "model.ts": "export interface Model { value: number }",
    "value.ts": "export const value = 1;",
    "reference.ts":
      '/// <reference path="./global.ts" />\nexport const settings: Settings = { value: 1 };',
    "types.ts":
      'import type { Model } from "./model.js"; export const model: Model = { value: 1 };',
    "main.ts":
      'import { value } from "./value.js"; export const result: number = value;',
  };
  const builder = createTypeScriptBuilder(
    { logFn() {} },
    path.join(root, "tsconfig.json"),
    {
      fileNames: Object.keys(sources).map((file) => path.join(root, file)),
      options: {
        target: ts.ScriptTarget.ES2024,
        module: ts.ModuleKind.ESNext,
        types: [],
        skipLibCheck: true,
      },
      errors: [],
    },
  );
  t.after(() => builder.languageService.dispose());
  let version = 0;
  async function build(changes: Record<string, string>) {
    const mtime = new Date(++version * 1000);
    for (const [file, source] of Object.entries(changes)) {
      fs.writeFileSync(path.join(root, file), source);
      builder.file(
        new BuildFile({
          cwd: root,
          path: file,
          contents: Buffer.from(source),
          mtime,
        }),
      );
    }
    const errors: string[] = [];
    await builder.build(
      () => {},
      (diagnostic) =>
        errors.push(
          `${path.basename(diagnostic.file?.fileName ?? "")}:${diagnostic.code}`,
        ),
    );
    return errors.sort();
  }
  assert.deepEqual(await build(sources), []);
  assert.deepEqual(
    await build({
      "global.ts": sources["global.ts"].replace("number", "string"),
      "model.ts": sources["model.ts"].replace("number", "string"),
      "value.ts": 'export const value = "one";',
    }),
    ["main.ts:2322", "reference.ts:2322", "types.ts:2322"],
  );
  assert.deepEqual(
    await build({
      "global.ts": sources["global.ts"],
      "model.ts": sources["model.ts"],
      "value.ts": sources["value.ts"],
    }),
    [],
  );
});
