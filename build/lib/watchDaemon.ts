/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { once } from "node:events";
import { lstatSync, mkdirSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    daemon: { type: "boolean" },
    attach: { type: "boolean" },
    detach: { type: "boolean" },
    wait: { type: "boolean" },
    restart: { type: "boolean" },
    kill: { type: "boolean" },
  },
});
if (positionals.length !== 1) {
  throw new Error("Expected a watcher script name");
}
const [task] = positionals;
const windows = process.platform === "win32";
const id = Bun.hash(JSON.stringify([process.cwd(), task])).toString(16);

function endpoint() {
  if (windows) {
    return `\\\\.\\pipe\\vswork-watch-${id}`;
  }
  const uid = process.getuid!();
  const dir = join(
    process.env.XDG_RUNTIME_DIR || tmpdir(),
    `vswork-watch-${uid}`,
  );
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== uid || stat.mode & 0o077) {
    throw new Error(`Unsafe watcher directory: ${dir}`);
  }
  return join(dir, id);
}

const path = endpoint();
const attach = "A";
const detach = "D";
const kill = "K";

function serve() {
  const clients = new Set<Socket>();
  const history: Uint8Array[] = [];
  let size = 0;
  let child: Bun.Subprocess | undefined;
  let status: number | undefined;
  let stopping = false;

  function stop() {
    if (stopping) {
      return;
    }
    if (!child) {
      finish();
      return;
    }
    stopping = true;
    if (windows) {
      Bun.spawnSync(["taskkill", "/PID", String(child.pid), "/T", "/F"], {
        stdio: ["ignore", "ignore", "ignore"],
      });
    } else {
      process.kill(-child.pid, "SIGTERM");
    }
  }

  // Output is base64, one chunk per line. Only the final status starts with a colon.
  function send(client: Socket, chunk: Uint8Array) {
    client.write(
      Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString(
        "base64",
      ) + "\n",
    );
  }

  async function forward(stream: ReadableStream<Uint8Array>) {
    for await (const chunk of stream) {
      history.push(chunk);
      size += chunk.length;
      while (size > 100_000_000) {
        size -= history.shift()!.length;
      }
      for (const client of clients) {
        send(client, chunk);
      }
    }
  }

  function finish() {
    server.close();
    for (const client of clients) {
      client.end(`:${status ?? 1}\n`);
    }
  }

  async function run() {
    const watcher = Bun.spawn([process.execPath, "run", task], {
      detached: true,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    child = watcher;
    const [code] = await Promise.all([
      watcher.exited,
      forward(watcher.stdout),
      forward(watcher.stderr),
    ]);
    status = watcher.signalCode || stopping ? 1 : code;
    child = undefined;
    if (!values.wait || clients.size || stopping) {
      finish();
    }
  }

  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    socket.on("close", () => clients.delete(socket));
    socket.on("data", (data) => {
      if (data.includes(kill)) {
        clients.add(socket);
        stop();
        return;
      }
      if (!child && status === undefined) {
        void run();
      }
      if (data.includes(detach)) {
        socket.end();
        return;
      }
      clients.add(socket);
      for (const chunk of history) {
        send(socket, chunk);
      }
      if (status !== undefined) {
        finish();
      }
    });
  });
  server.listen(path);
  process.on("SIGTERM", stop);
}

async function connect(start: boolean) {
  for (let attempt = 0; ; attempt++) {
    try {
      const socket = createConnection(path);
      await once(socket, "connect");
      return socket;
    } catch (error) {
      if (!["ENOENT", "ECONNREFUSED"].includes(error.code) || attempt >= 100) {
        throw error;
      }
      if (!attempt) {
        if (!start) {
          return;
        }
        if (!windows && error.code === "ECONNREFUSED") {
          rmSync(path, { force: true });
        }
        const args = [process.execPath, import.meta.path, task, "--daemon"];
        if (values.wait) {
          args.push("--wait");
        }
        Bun.spawn(args, {
          detached: true,
          stdio: ["ignore", "ignore", "ignore"],
        }).unref();
      }
      await Bun.sleep(20);
    }
  }
}

async function main() {
  let socket = await connect(!values.kill && !values.attach && !values.restart);
  if (socket && (values.kill || values.restart)) {
    socket.resume();
    socket.write(kill);
    await once(socket, "close");
    socket = undefined;
  }
  if (values.restart) {
    socket = await connect(true);
  }
  if (!socket) {
    if (values.attach) {
      console.error("No watcher running.");
      process.exitCode = 1;
    }
    return;
  }
  if (values.detach) {
    socket.end(detach);
    return;
  }
  const lines = createInterface({ input: socket });
  socket.write(attach);
  console.log("Press Ctrl-C to detach, Ctrl-D to kill.");
  process.stdin.setRawMode?.(true);
  process.on("exit", () => process.stdin.setRawMode?.(false));
  let killing = false;
  process.stdin.on("data", (data) => {
    if (data.includes(3)) {
      process.exit(0);
    }
    if (data.includes(4)) {
      killing = true;
      socket.write(kill);
    }
  });
  for await (const line of lines) {
    if (line.startsWith(":")) {
      process.exit(killing ? 0 : Number(line.slice(1)));
    }
    if (!process.stdout.write(Buffer.from(line, "base64"))) {
      await once(process.stdout, "drain");
    }
  }
  process.exit(1);
}

if (values.daemon) {
  serve();
} else {
  await main();
}
