/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { deepStrictEqual, strictEqual, ok } from "assert";
import * as cp from "child_process";
import { stub } from "sinon";
import { ensureNoDisposablesAreLeakedInTestSuite } from "@vswork/core/tests/common/utils.js";
import { DEFAULT_TERMINAL_OSX } from "../../../src/externalTerminal/common/externalTerminal.js";
import {
  LinuxExternalTerminalService,
  MacExternalTerminalService,
  WindowsExternalTerminalService,
} from "../../../src/externalTerminal/node/externalTerminalService.js";

async function captureSpawn(run: (spawner: typeof cp) => Promise<void>) {
  const spawner = { ...cp };
  const spawn = stub(spawner, "spawn").callsFake(() => {
    const child = new cp.ChildProcess();
    queueMicrotask(() => child.emit("exit", 0, null));
    return child;
  });
  try {
    await run(spawner);
    strictEqual(spawn.callCount, 1);
    const [command, args, options] = spawn.firstCall.args;
    return { command, args, options };
  } finally {
    spawn.restore();
  }
}

suite("ExternalTerminalService", () => {
  ensureNoDisposablesAreLeakedInTestSuite();
  const cwd = "path/to/workspace";
  const settings = {
    windowsExec: "testWindowsShell",
    osxExec: "testOSXShell",
    linuxExec: "testLinuxShell",
  };

  test(`WinTerminalService - uses terminal from configuration`, async () => {
    const { command, args, options } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        settings,
        "cmd",
        cwd,
      ),
    );
    strictEqual(command, "cmd");
    strictEqual(args?.at(-1), settings.windowsExec);
    strictEqual(options?.cwd, cwd);
  });

  test(`WinTerminalService - uses default terminal when configuration.terminal.external.windowsExec is undefined`, async () => {
    const { args } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        {},
        "cmd",
        cwd,
      ),
    );
    strictEqual(
      args?.at(-1),
      WindowsExternalTerminalService.getDefaultTerminalWindows(),
    );
  });

  test(`WinTerminalService - cwd is correct regardless of case`, async () => {
    const { options } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        settings,
        "cmd",
        "c:/foo",
      ),
    );
    strictEqual(options?.cwd, "C:/foo");
  });

  test(`WinTerminalService - cmder should be spawned differently`, async () => {
    const { args, options } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        { windowsExec: "cmder" },
        "cmd",
        "c:/foo",
      ),
    );
    deepStrictEqual(args, ["C:/foo"]);
    strictEqual(options, undefined);
  });

  test(`WinTerminalService - windows terminal should open workspace directory`, async () => {
    const { options } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        settings,
        "wt",
        "c:/foo",
      ),
    );
    strictEqual(options?.cwd, "C:/foo");
  });

  test(`WinTerminalService - does not spawn detached, which would disable Ctrl+C in the terminal (#205417)`, async () => {
    const { options } = await captureSpawn((spawner) =>
      new WindowsExternalTerminalService().spawnTerminal(
        spawner,
        settings,
        "cmd",
        "c:/foo",
      ),
    );
    ok(options);
    strictEqual(!!options.detached, false);
  });

  test(`MacTerminalService - uses terminal from configuration`, async () => {
    const { args } = await captureSpawn((spawner) =>
      new MacExternalTerminalService().spawnTerminal(spawner, settings, cwd),
    );
    strictEqual(args?.[1], settings.osxExec);
  });

  test(`MacTerminalService - uses default terminal when configuration.terminal.external.osxExec is undefined`, async () => {
    const { args } = await captureSpawn((spawner) =>
      new MacExternalTerminalService().spawnTerminal(spawner, {}, cwd),
    );
    strictEqual(args?.[1], DEFAULT_TERMINAL_OSX);
  });

  test(`MacTerminalService - Ghostty.app should be spawned correctly`, async () => {
    const { command, args, options } = await captureSpawn((spawner) =>
      new MacExternalTerminalService().spawnTerminal(
        spawner,
        { osxExec: "Ghostty.app" },
        cwd,
      ),
    );
    strictEqual(command, "/usr/bin/open");
    deepStrictEqual(args, ["-a", "Ghostty.app", cwd]);
    strictEqual(options?.cwd, cwd);
  });

  test(`LinuxTerminalService - uses terminal from configuration`, async () => {
    const { command, options } = await captureSpawn((spawner) =>
      new LinuxExternalTerminalService().spawnTerminal(spawner, settings, cwd),
    );
    strictEqual(command, settings.linuxExec);
    strictEqual(options?.cwd, cwd);
  });

  test(`LinuxTerminalService - Ghostty should be spawned with working directory`, async () => {
    const { command, args, options } = await captureSpawn((spawner) =>
      new LinuxExternalTerminalService().spawnTerminal(
        spawner,
        { linuxExec: "ghostty" },
        cwd,
      ),
    );
    strictEqual(command, "ghostty");
    deepStrictEqual(args, [`--working-directory=${cwd}`]);
    strictEqual(options?.cwd, cwd);
  });

  test(`LinuxTerminalService - uses default terminal when configuration.terminal.external.linuxExec is undefined`, async () => {
    const { command } = await captureSpawn((spawner) =>
      new LinuxExternalTerminalService().spawnTerminal(spawner, {}, cwd),
    );
    strictEqual(
      command,
      await LinuxExternalTerminalService.getDefaultTerminalLinuxReady(),
    );
  });
});
