/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

async function git(repo: string, args: string[], stdin?: Buffer) {
  const child = Bun.spawn(["git", "-C", repo, ...args], {
    stdin: stdin ?? "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [status, bytes, stderr] = await Promise.all([
    child.exited,
    Bun.readableStreamToArrayBuffer(child.stdout),
    Bun.readableStreamToText(child.stderr),
  ]);
  if (status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${stderr}`);
  }
  return Buffer.from(bytes);
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export async function repoRoot(path: string) {
  return utf8.decode(await git(path, ["rev-parse", "--show-toplevel"])).trim();
}

type History =
  | { since: string; after?: never; until: string }
  | { after: string; since?: never; until: string };

export async function firstParentCommits(repo: string, range: History) {
  const revisions =
    range.after !== undefined
      ? [`${range.after}..${range.until}`]
      : [`--since=${range.since}`, range.until];
  const revision = range.after ?? range.until;
  if (revision.startsWith("-")) {
    throw new Error(`invalid revision: ${revision}`);
  }
  const data = await git(repo, [
    "log",
    "--first-parent",
    "--reverse",
    "--format=%H %P%x09%s",
    ...revisions,
  ]);
  const commits: [string, string, string][] = [];
  for (const line of utf8.decode(data).split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab >= 0) {
      const [sha, parent] = line.slice(0, tab).split(" ", 2);
      commits.push([sha, parent, line.slice(tab + 1)]);
    }
  }
  return commits;
}

interface BlameSelection {
  selected: boolean;
  integration: boolean;
  runAll: string | null;
  runAllIntegration: string | null;
}

function blameReporter(count: number, test: string) {
  let hits = 0;
  function record(sha: string, subject: string, selection: BlameSelection) {
    const { selected, integration, runAll, runAllIntegration } = selection;
    let reason = "";
    if (runAll !== null) {
      reason = `  [run everything: ${runAll}]`;
    } else if (integration && runAllIntegration !== null) {
      reason = `  [run every integration test: ${runAllIntegration}]`;
    } else if (!selected) {
      return null;
    }
    hits++;
    return `${sha.slice(0, 12)} ${subject}${reason}`;
  }
  return {
    record,
    finish: (ms: number) =>
      `${hits} of ${count} commits can affect ${test} (${ms} ms)`,
  };
}

type Tree = [path: string, oid: string][];

export async function tree(repo: string, revision: string) {
  if (revision.startsWith("-")) {
    throw new Error(`invalid revision: ${revision}`);
  }
  const data = await git(repo, [
    "ls-tree",
    "-r",
    "-z",
    "--full-tree",
    revision,
    "--",
  ]);
  const entries: Tree = [];
  for (const record of utf8.decode(data).split("\0")) {
    const tab = record.indexOf("\t");
    const [, kind, oid] = record.slice(0, tab).split(" ");
    if (tab >= 0 && kind === "blob" && oid) {
      entries.push([record.slice(tab + 1), oid]);
    }
  }
  return entries;
}

export async function changes(repo: string, base: string, head: string) {
  if (base.startsWith("-") || head.startsWith("-")) {
    throw new Error(`invalid revision: ${base.startsWith("-") ? base : head}`);
  }
  const data = await git(repo, [
    "diff-tree",
    "-r",
    "-z",
    "--no-renames",
    "--no-commit-id",
    base,
    head,
  ]);
  const fields = utf8.decode(data).split("\0");
  const result = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [before, after, old, next] = fields[i].slice(1).split(" ");
    if (before !== "160000" && after !== "160000") {
      result.push({
        path: fields[i + 1],
        old: /^0+$/.test(old) ? null : old,
        new: /^0+$/.test(next) ? null : next,
      });
    }
  }
  return result;
}

async function batch(repo: string, ids: string[]) {
  const data = await git(
    repo,
    ["cat-file", "--batch", "--buffer"],
    Buffer.from(ids.join("\n") + "\n"),
  );
  let offset = 0;
  return ids.map((id) => {
    const end = data.indexOf(10, offset);
    const header = data.toString("utf8", offset, end);
    const [oid, type, length] = header.split(" ");
    if (end < 0 || type !== "blob") {
      throw new Error(`${id} is not a blob: ${header.trim()}`);
    }
    const size = Number(length);
    offset = end + 1 + size;
    if (
      oid !== id ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      data[offset] !== 10
    ) {
      throw new Error(`invalid git cat-file response for ${id}`);
    }
    const blob = data.subarray(end + 1, offset);
    offset++;
    return blob;
  });
}

export async function* blobs(repo: string, ids: string[]) {
  const chunk = 256;
  const pending = [];
  for (let i = 0; i < ids.length || pending.length;) {
    // Keep a bounded window in flight while the analyzer consumes earlier batches.
    while (pending.length < 6 && i < ids.length) {
      pending.push(Promise.allSettled([batch(repo, ids.slice(i, i + chunk))]));
      i += chunk;
    }
    const [result] = await pending.shift()!;
    if (result.status === "rejected") {
      throw result.reason;
    }
    yield result.value;
  }
}

type Replay = typeof import("./replay.ts").replayReporter;
type HistoryOptions =
  | { after: string; until: string; test: string }
  | {
      since: string;
      until: string;
      out: string | null;
      hubs: boolean;
      test?: never;
    };
type Diff = Awaited<ReturnType<typeof changes>>;

// Git trees use UTF-8 byte order. Diff output can have a custom order from diff.orderFile.
function comparePaths(a: string, b: string) {
  return Buffer.from(a).compare(Buffer.from(b));
}

export function applyChanges(base: Tree, diff: Diff) {
  const entries: Tree = [];
  const fresh: Tree = [];
  // Send contiguous slices of the previous snapshot and of the newly analyzed entries.
  const order: [fresh: boolean, start: number, end: number][] = [];
  function append(row: Tree[number], index: number, isFresh: boolean) {
    entries.push(row);
    const last = order.at(-1);
    if (last && last[0] === isFresh && last[2] === index) {
      last[2]++;
    } else {
      order.push([isFresh, index, index + 1]);
    }
  }
  let i = 0;
  for (const change of diff.toSorted((a, b) => comparePaths(a.path, b.path))) {
    while (i < base.length && comparePaths(base[i][0], change.path) < 0) {
      append(base[i], i, false);
      i++;
    }
    if (base[i]?.[0] === change.path) {
      i++;
    }
    if (change.new !== null) {
      const entry: Tree[number] = [change.path, change.new];
      append(entry, fresh.length, true);
      fresh.push(entry);
    }
  }
  while (i < base.length) {
    append(base[i], i, false);
    i++;
  }
  return { entries, update: { changes: diff, fresh, order } };
}

type Update = ReturnType<typeof applyChanges>["update"];
interface HistoryClient {
  snapshot(entries: Tree): Promise<number>;
  blame(update: Update, test: string): Promise<BlameSelection>;
  replay(
    update: Update,
    hubs: boolean,
  ): Promise<import("./replay.ts").ReplayStep>;
  print(line: string): Promise<void>;
}

export async function runHistory(
  repo: string,
  options: HistoryOptions,
  replay: Replay,
  client: HistoryClient,
) {
  const commits = await firstParentCommits(repo, options);
  if (!commits.length) {
    throw new Error(
      options.test !== undefined ? "no commits in range" : "no commits",
    );
  }
  const mode =
    options.test !== undefined
      ? {
          blame: blameReporter(commits.length, options.test),
          test: options.test,
        }
      : {
          replay: replay(options.since, options.out, options.hubs),
          hubs: options.hubs,
        };
  const start = performance.now();
  let entries = await tree(repo, commits[0][1]);
  const analyzed = await client.snapshot(entries);
  if (mode.replay) {
    console.error(
      `initial snapshot: ${analyzed} files analyzed in ${Math.floor(performance.now() - start)} ms`,
    );
  }
  for (const [sha, base, subject] of commits) {
    const before = performance.now();
    const { entries: head, update } = applyChanges(
      entries,
      await changes(repo, base, sha),
    );
    entries = head;
    if (mode.blame) {
      const selection = await client.blame(update, mode.test);
      const line = mode.blame.record(sha, subject, selection);
      if (line !== null) {
        await client.print(line);
      }
    } else {
      const diffMs = performance.now() - before;
      const step = await client.replay(update, mode.hubs);
      step.ms = Math.floor(step.ms + diffMs);
      mode.replay.record(sha, subject, step);
    }
  }
  if (mode.blame) {
    console.error(mode.blame.finish(Math.floor(performance.now() - start)));
  } else {
    const [summary, error] = mode.replay.finish();
    await client.print(summary);
    if (error !== null) {
      console.error("Error: " + error);
      return 101;
    }
  }
  return 0;
}

// Slots index the graph worker's facts for the lifetime of one engine.
export function analysisCache() {
  const slots = new Map<string, number>();
  return (ids: string[]) => {
    const missing: number[] = [];
    const indices = ids.map((oid, i) => {
      const cached = slots.get(oid);
      if (cached !== undefined) {
        return cached;
      }
      const slot = slots.size;
      slots.set(oid, slot);
      missing.push(i);
      return slot;
    });
    return { indices, missing };
  };
}

export async function serve(path: string, replay: Replay) {
  const plan = analysisCache();
  const out = Bun.stdout.writer();
  async function reply(value: unknown) {
    out.write(JSON.stringify(value) + "\n");
    await out.flush();
  }
  try {
    const repo = await repoRoot(path);
    await reply(repo);
    const input = console[Symbol.asyncIterator]();
    // Analysis can request historical blobs before returning a selection.
    async function receive() {
      while (true) {
        const { value, done } = await input.next();
        if (done || !value) {
          return;
        }
        const request = JSON.parse(value);
        if (request.history || request.result !== undefined) {
          return request;
        }
        if (request.analyze || request.blobs) {
          let ids: string[] = request.blobs;
          if (request.analyze) {
            const batch = plan(request.analyze);
            await reply(batch);
            ids = batch.missing.map((i) => request.analyze[i]);
          }
          if (!ids.length) {
            continue;
          }
          for await (const group of blobs(repo, ids)) {
            for (const data of group) {
              out.write(`${data.length}\n`);
              out.write(data);
            }
            await out.flush();
          }
        } else {
          await reply(
            request.tree !== undefined
              ? await tree(repo, request.tree)
              : await changes(repo, request.base, request.head),
          );
        }
      }
    }
    const request = await receive();
    if (request?.history) {
      async function call(action: unknown) {
        await reply(action);
        return (await receive()).result;
      }
      const status = await runHistory(repo, request.history, replay, {
        snapshot: call,
        blame: (update, test) => call({ Blame: [update, test] }),
        replay: (update, hubs) => call({ Replay: [update, hubs] }),
        print: (line) => call({ Print: line }),
      });
      await reply({ Exit: status });
    }
  } catch (error) {
    await reply({
      error: error instanceof Error ? error.message : String(error),
      errno: error.errno,
    });
  }
}
