/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  existsSync as hasOutput,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync as writeRunner,
} from "node:fs";
import { tmpdir } from "node:os";
import { join as runnerPath } from "node:path";

type RunnerFacts = { specs: string[]; names: string[] };
export type RunnerInput = { runners: [path: string, source: string][] };

type Source = { file: string; source: string };

// Recognize only diagnostics that abort parsing. Duplicate bindings and
// missing const initializers can still have a complete declaration graph.
const fatalMessages = new Set([
  "Unexpected token",
  "Property destructuring pattern expected.",
  "Array element destructuring pattern expected.",
  "Property assignment expected.",
  "Unterminated regular expression",
  "Empty parenthesized expression",
  "Expected a semicolon or an implicit semicolon after a statement, but found none",
]);

type Diagnostic = {
  filename: string;
  message: string;
  severity: string;
  code?: string;
  labels?: { label?: string; span: { offset: number } }[];
};

function diagnostics(output: Buffer) {
  const files = new Map<string, Diagnostic[]>();
  let report: { diagnostics?: Diagnostic[] };
  try {
    report = JSON.parse(output.toString());
  } catch {
    return files;
  }
  for (const diagnostic of report.diagnostics ?? []) {
    if (diagnostic.severity === "error" && !diagnostic.code) {
      const list = files.get(diagnostic.filename) ?? [];
      list.push(diagnostic);
      files.set(diagnostic.filename, list);
    }
  }
  return files;
}

function recover(source: string, errors: Diagnostic[]) {
  const bytes = Buffer.from(source);
  for (const { message, labels } of errors) {
    // A dangling string after a complete statement can be recovered.
    const offset = labels?.[0]?.span.offset;
    const initializer =
      message === "Unterminated string" &&
      offset !== undefined &&
      /^\s*(?:export\s+)?const\s+[\w$]+\s*=\s*$/.test(
        bytes.toString("utf8", 0, offset),
      );
    // OXC can recover a type, optional marker or initializer after a rest binding.
    const expected =
      /^Expected `[^`]+`(?: or `[^`]+`)? but found `([^`]+)`$/.exec(message);
    if (
      initializer ||
      fatalMessages.has(message) ||
      (expected && (!/^[?:=]$/.test(expected[1]) || !source.includes("...")))
    ) {
      return `{"Fatal":${Bun.hash.xxHash3(bytes)}}`;
    }
  }
  // Keep offsets intact. The plugin verifies each edit against its AST and
  // restores the original spelling before hashing and binding.
  const positions = new Map<number, string>();
  for (const { message, labels } of errors) {
    if (
      !labels?.length ||
      (message !== "Missing initializer in const declaration" &&
        !/^Identifier `[^`]+` has already been declared$/.test(message))
    ) {
      return;
    }
    for (const { span } of labels) {
      let end = span.offset;
      while (
        bytes[end - 1] === 32 ||
        (bytes[end - 1] >= 9 && bytes[end - 1] <= 13)
      ) {
        end--;
      }
      if (end >= 5 && bytes.toString("utf8", end - 5, end) === "const") {
        positions.set(end - 5, "const");
      } else if (end >= 3 && bytes.toString("utf8", end - 3, end) === "let") {
        positions.set(end - 3, "let");
      } else if (end >= 4 && bytes.toString("utf8", end - 4, end) === "type") {
        const name = /^Identifier `([a-zA-Z_]\w*)`/.exec(message)?.[1];
        if (
          !name ||
          source.includes("$" + name.slice(1)) ||
          bytes.toString("utf8", span.offset, span.offset + name.length) !==
            name
        ) {
          return;
        }
        if (span !== labels[0].span) {
          positions.set(span.offset, name);
        }
      } else {
        return;
      }
    }
  }
  for (const [pos, name] of positions) {
    bytes.write(name === "const" ? "var  " : name === "let" ? "var" : "$", pos);
  }
  return { source: bytes.toString(), positions: [...positions] };
}

function scanFiles<T extends Source>(
  missing: T[],
  pluginSource: string,
  policy: string,
  accept: (item: T, json: string) => void,
  modules = false,
) {
  for (let start = 0; start < missing.length; start += 256) {
    let pending = missing.slice(start, start + 256);
    // Lint only the supplied Git blobs. Never resolve a repository plugin or config.
    let dir: string | undefined;
    try {
      dir = mkdtempSync(runnerPath(tmpdir(), "ripple-"));
      const plugin = runnerPath(dir, "capture.ts");
      writeRunner(plugin, pluginSource);
      if (modules) {
        writeRunner(
          runnerPath(dir, "runnerPlugin.ts"),
          process.env.RIPPLE_PARSER!,
        );
        writeRunner(runnerPath(dir, "facts.ts"), process.env.RIPPLE_FACTS!);
      }
      writeRunner(
        runnerPath(dir, "scan.json"),
        JSON.stringify({
          categories: { correctness: "off" },
          jsPlugins: [{ name: "ripple", specifier: plugin }],
          rules: { "ripple/capture": "warn" },
        }),
      );
      for (const item of pending) {
        writeRunner(runnerPath(dir, item.file), item.source);
      }
      for (let pass = 0; pass < 2 && pending.length; pass++) {
        const result = Bun.spawnSync(
          [
            process.execPath,
            "--no-env-file",
            process.platform === "win32"
              ? "--config=NUL"
              : "--config=/dev/null",
            "lint",
            "--no-script",
            "--threads=1",
            "--no-inline-config",
            "--disable-nested-config",
            "--no-ignore",
            "--format=json",
            "-c",
            "scan.json",
            ...pending.map((item) => item.file),
          ],
          {
            cwd: dir,
            env: {
              ...process.env,
              RIPPLE_POLICY: policy,
              RIPPLE_RETRY: String(pass),
            },
            stdout: "pipe",
            stderr: "ignore",
          },
        );
        if (result.exitCode !== 0 && result.exitCode !== 1) {
          break;
        }
        const reports =
          modules && pass === 0 && result.exitCode === 1
            ? diagnostics(result.stdout)
            : undefined;
        const retry: T[] = [];
        for (const item of pending) {
          const output = runnerPath(dir, item.file + ".json");
          const errors = reports?.get(item.file);
          if (hasOutput(output)) {
            accept(item, readFileSync(output, "utf8"));
          } else if (errors) {
            const repaired = recover(item.source, errors);
            if (typeof repaired === "string") {
              accept(item, repaired);
            } else if (repaired) {
              writeRunner(runnerPath(dir, item.file), repaired.source);
              writeRunner(
                runnerPath(dir, item.file + ".positions"),
                JSON.stringify(repaired.positions),
              );
              retry.push(item);
            }
          }
        }
        pending = retry;
      }
    } catch (error) {
      if (
        !["EDQUOT", "ENOSPC", "EACCES", "EROFS", "ENOENT", "ENOTDIR"].includes(
          error.code,
        )
      ) {
        throw error;
      }
      break;
    } finally {
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

export function scanModules(
  modules: [source: string, path: string][],
  policy: string,
) {
  const results = modules.map(() => "null");
  const files = modules.flatMap(([source, path], index) => {
    const extension = /\.(?:[cm]?[jt]s|[jt]sx)$/.exec(path)?.[0];
    // Bun lint accepts JSX in plain JavaScript, unlike the native parser.
    if (
      !extension ||
      /\.d\.[cm]?ts$/.test(path) ||
      (extension.endsWith("js") && source.includes("<"))
    ) {
      return [];
    }
    return [{ file: index + extension, source, index }];
  });
  scanFiles(
    files,
    process.env.RIPPLE_MODULES!,
    policy,
    (item, json) => (results[item.index] = json),
    true,
  );
  return "[" + results.join(",") + "]";
}

export function runnerParser(
  aliases: string[],
  loaders: string[],
  pluginSource: string,
) {
  const policy = JSON.stringify({ aliases, loaders });
  const cache = new Map<string, RunnerFacts>();
  return ({ runners }: RunnerInput) => {
    const batch = runners.map(([path, source], i) => {
      const extension = /\.[cm]?[jt]sx?$/.exec(path)?.[0];
      const key =
        extension + ":" + Bun.CryptoHasher.hash("sha256", source, "hex");
      return {
        source,
        key,
        file: extension ? i + extension : "",
        facts: cache.get(key),
      };
    });
    const missing = batch.filter((item) => item.file && !item.facts);
    scanFiles(missing, pluginSource, policy, (item, json) => {
      const { specs, names }: RunnerFacts = JSON.parse(json);
      item.facts = {
        specs,
        names: names.map((name) =>
          String(Bun.hash.xxHash3(Buffer.from(name)) | 1n),
        ),
      };
      cache.set(item.key, item.facts);
    });
    return batch.map((item) => item.facts ?? null);
  };
}
