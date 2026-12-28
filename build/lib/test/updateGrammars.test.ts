/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("grammar updates run in the extension directory and propagate integration failures", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "grammar update-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const extension = join(root, "src/extensions/example");
  await Bun.write(
    join(root, "package.json"),
    JSON.stringify({ scripts: { setup: "echo installed" } }),
  );
  await Bun.write(
    join(extension, "package.json"),
    JSON.stringify({ scripts: { "update-grammar": "echo updated > result" } }),
  );
  await Bun.write(join(root, "build/scripts/test-integration.sh"), "exit 23\n");
  await Bun.write(
    join(root, "build/scripts/test-integration.bat"),
    "@exit /b 23\r\n",
  );

  const script = join(
    import.meta.dirname,
    "../../../src/extensions/build/update-all-grammars.mts",
  );
  const result = await Bun.$`bun ${script}`.cwd(root).quiet().nothrow();
  assert.equal(result.exitCode, 23, result.stderr.toString());
  assert.equal(
    (await Bun.file(join(extension, "result")).text()).trim(),
    "updated",
  );
});
