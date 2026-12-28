/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("watcher replays output across detach, restarts once and stops on Ctrl-D", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "watcher-"));
  const command = [
    process.execPath,
    join(import.meta.dirname, "watchDaemon.ts"),
    "watch",
  ];
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ scripts: { watch: "bun fixture.ts" } }),
  );
  writeFileSync(
    join(cwd, "fixture.ts"),
    `
		import { appendFileSync } from 'node:fs';
		appendFileSync('starts', process.pid + '\\n');
		console.log('ready', process.pid);
		setTimeout(() => process.exit(2), 15000);
	`,
  );
  async function session(key: string, ...args: string[]) {
    const client = Bun.spawn([...command, ...args], {
      cwd,
      stdin: "pipe",
      stdout: "pipe",
      timeout: 10000,
    });
    let output = "";
    for await (const chunk of client.stdout) {
      output += Buffer.from(chunk).toString();
      if (output.includes("ready ") && key) {
        client.stdin.write(key);
        await client.stdin.flush();
        key = "";
      }
    }
    assert.equal(await client.exited, 0, output);
    assert.match(output, /ready \d+/);
    return output.match(/ready (\d+)/)![1];
  }
  try {
    const pid = await session("\x03");
    assert.equal(await session("\x03", "--attach"), pid);
    const replacement = await session("\x04", "--restart");
    assert.notEqual(replacement, pid);
    assert.equal(
      readFileSync(join(cwd, "starts"), "utf8"),
      `${pid}\n${replacement}\n`,
    );
    assert.equal(
      Bun.spawnSync([...command, "--attach"], { cwd, timeout: 2000 }).exitCode,
      1,
    );
  } finally {
    Bun.spawnSync([...command, "--kill"], { cwd, timeout: 2000 });
    rmSync(cwd, { recursive: true, force: true });
  }
});
