/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "assert";
import { suite, test } from "node:test";
import {
  getChangedFiles,
  getChangedFilesScope,
  splitFiles,
  getHygieneScope,
  parseNameStatus,
  type IChangedFile,
} from "../changedFiles.ts";

function modified(...paths: string[]): IChangedFile[] {
  return paths.map((path) => ({ path, deleted: false }));
}

function deleted(...paths: string[]): IChangedFile[] {
  return paths.map((path) => ({ path, deleted: true }));
}

suite("changedFiles", () => {
  test("parses git name-status output", () => {
    assert.deepStrictEqual(
      parseNameStatus(
        "M\0src/a.ts\0A\0src/b ts.ts\0D\0src/c.ts\0T\0src/d.ts\0",
      ),
      [
        ...modified("src/a.ts", "src/b ts.ts"),
        ...deleted("src/c.ts"),
        ...modified("src/d.ts"),
      ],
    );
  });

  test("lists no changes between HEAD and HEAD", () => {
    assert.deepStrictEqual(getChangedFiles("HEAD"), []);
  });

  test("checks every file when the changes cannot be listed", () => {
    const scope = getChangedFilesScope("refs/heads/does-not-exist", () =>
      assert.fail("Unexpected scope computation"),
    );
    assert.deepStrictEqual(
      {
        kind: scope.kind,
        reason: scope.reason.startsWith(
          "the files changed since refs/heads/does-not-exist could not be listed",
        ),
      },
      { kind: "full", reason: true },
    );
  });

  test("keeps every group within the limit for alternating long and short paths", () => {
    const files = Array.from({ length: 8 }, (_, index) =>
      `${index}`.padEnd(index % 2 === 0 ? 18 : 5, "x"),
    );
    const maxLength = 30;
    const groups = splitFiles(files, maxLength);

    assert.deepStrictEqual(
      {
        withinLimit: groups.every(
          (group) => group.join(" ").length + 1 <= maxLength,
        ),
        files: groups.flat().sort(),
      },
      {
        withinLimit: true,
        files: files.slice().sort(),
      },
    );
  });

  suite("hygiene", () => {
    test("checks the changed files", () => {
      assert.deepStrictEqual(
        getHygieneScope([
          ...modified("src/core/src/common/strings.ts", "README.md"),
          ...deleted("src/core/src/common/async.ts"),
        ]),
        {
          kind: "files",
          files: ["README.md", "src/core/src/common/strings.ts"],
          reason: "changed files",
        },
      );
    });

    test("checks every file when the checks change", () => {
      assert.deepStrictEqual(
        [
          modified("build/hygiene.ts"),
          modified("build/lib/stylelint/vscode-known-variables.json"),
          modified("bunfig.toml"),
          deleted("bun.lock"),
        ].map((changes) => getHygieneScope(changes)),
        [
          { kind: "full", reason: "build/hygiene.ts changed" },
          {
            kind: "full",
            reason: "build/lib/stylelint/vscode-known-variables.json changed",
          },
          { kind: "full", reason: "bunfig.toml changed" },
          { kind: "full", reason: "bun.lock changed" },
        ],
      );
    });
  });
});
