/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isBuiltin } from "node:module";
import { posix } from "node:path";

const metadata = new Set([
  "description",
  "repository",
  "bugs",
  "homepage",
  "author",
  "license",
  "private",
  "funding",
  "keywords",
]);
const dependencies = new Set([
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
  "overrides",
]);

export interface PackageConfig {
  testScripts?: string[];
  ignoredFields?: string[];
  toolchain?: string[];
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function changes(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(
      (key) =>
        !Object.hasOwn(before, key) ||
        !Object.hasOwn(after, key) ||
        !Bun.deepEquals(before[key], after[key]),
    )
    .sort();
}

function packageImpact(config: PackageConfig, files: PackageFiles) {
  const a = parse(files.before);
  const b = parse(files.after);
  const packages = new Set<string>();
  const installed = new Set<string>();
  let packageJson = false;
  let runAll: string | undefined;
  for (const key of changes(a, b)) {
    if (key === "scripts") {
      const script = changes(fields(a[key]), fields(b[key])).find(
        (name) =>
          config.testScripts?.includes(name) ||
          config.testScripts?.includes(name.replace(/^(pre|post)/, "")),
      );
      if (script) {
        runAll = `package.json script '${script}'`;
      }
    } else if (key === "allowScripts") {
      for (const specifier of changes(fields(a[key]), fields(b[key]))) {
        const version = specifier.indexOf("@", 1);
        installed.add(version < 0 ? specifier : specifier.slice(0, version));
      }
    } else if (dependencies.has(key)) {
      packageJson = true;
      for (const name of changes(fields(a[key]), fields(b[key]))) {
        packages.add(name);
      }
    } else if (!metadata.has(key) && !config.ignoredFields?.includes(key)) {
      packageJson = true;
    }
  }
  return { packages, installed, packageJson, runAll };
}

interface PackageFiles {
  before?: string;
  after?: string;
  lockChanged?: boolean;
  lockBefore?: string;
  lockAfter?: string;
}

function parse(text?: string): Record<string, unknown> {
  try {
    return text ? fields(JSON.parse(text)) : {};
  } catch {
    return {};
  }
}

function packageName(path: string) {
  const prefix = "node_modules/";
  const index = path.lastIndexOf(prefix);
  return index < 0 ? undefined : path.slice(index + prefix.length);
}

function resolution(packages: Record<string, unknown>, path: string) {
  if (!Object.hasOwn(packages, path)) {
    return undefined;
  }
  const { version, resolved, integrity } = fields(packages[path]);
  return [version ?? null, resolved ?? null, integrity ?? null];
}

function addDependents(
  entries: Record<string, unknown>,
  dependents: Map<string, Set<string>>,
) {
  for (const [path, entry] of Object.entries(entries)) {
    const name = packageName(path);
    if (name === undefined) {
      continue;
    }
    const pkg = fields(entry);
    for (const key of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
    ]) {
      for (const dep of Object.keys(fields(pkg[key]))) {
        let parents = dependents.get(dep);
        if (!parents) {
          parents = new Set();
          dependents.set(dep, parents);
        }
        parents.add(name);
      }
    }
  }
}

export function dependencyImpact(config: PackageConfig, files: PackageFiles) {
  const { packages, installed, packageJson, runAll } = packageImpact(
    config,
    files,
  );
  const after =
    files.lockChanged || installed.size
      ? fields(parse(files.lockAfter).packages)
      : {};
  const before = fields(parse(files.lockBefore).packages);
  if (files.lockChanged) {
    for (const path of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const name = packageName(path);
      if (
        name !== undefined &&
        !Bun.deepEquals(resolution(before, path), resolution(after, path))
      ) {
        installed.add(name);
      }
    }
  }
  // Only installation changes propagate. Removed edges can still lead to affected consumers.
  if (installed.size) {
    const dependents = new Map<string, Set<string>>();
    addDependents(before, dependents);
    addDependents(after, dependents);
    for (const name of installed) {
      packages.add(name);
      for (const parent of dependents.get(name) ?? []) {
        installed.add(parent);
      }
    }
  }
  return { packages: [...packages].sort(), packageJson, runAll };
}

export interface RunnerRoot {
  path: string;
  group: string;
  scope: "all" | "integration";
}

interface PendingScript extends RunnerRoot {
  loadedBy?: string;
}

export interface RunnerScript extends PendingScript {
  imports: string[];
}

function relativePath(importer: string, specifier: string) {
  const joined = posix.join(posix.dirname(importer), specifier);
  if (joined === ".." || joined.startsWith("../")) {
    return;
  }
  return joined === "." || joined === "./" ? "" : joined.replace(/\/$/, "");
}

function resolveFile(
  file: string | undefined,
  files: Set<string> | Map<string, number>,
) {
  if (file === undefined) {
    return;
  }
  const candidates = file.endsWith(".js")
    ? [file.slice(0, -3) + ".ts", file.slice(0, -3) + ".tsx", file]
    : file.endsWith(".mjs")
      ? [file.slice(0, -4) + ".mts", file]
      : [file, `${file}.ts`, `${file}/index.ts`, `${file}.js`];
  return candidates.find((candidate) => files.has(candidate));
}

type Aliases = [string, string][];

function resolveAlias(specifier: string, aliases: Aliases) {
  const alias = aliases.find(([key]) => specifier.startsWith(key));
  return alias && alias[1] + specifier.slice(alias[0].length);
}

interface HarnessSnapshot {
  aliases: Aliases;
  paths: string[];
  sources: string[];
}

// Runner paths can also appear inside templates or comments.
function* aliasPaths(source: string, aliases: HarnessSnapshot["aliases"]) {
  const pathToken = /[a-zA-Z0-9_./@-]*/y;
  for (const [prefix] of aliases) {
    for (let offset = 0; offset <= source.length;) {
      const start = source.indexOf(prefix, offset);
      if (start < 0) {
        break;
      }
      offset = start + Math.max(1, prefix.length);
      if (start && /[a-zA-Z0-9_.@-]/.test(source[start - 1])) {
        continue;
      }
      pathToken.lastIndex = start;
      pathToken.test(source);
      let end = pathToken.lastIndex;
      while (
        end > start &&
        (source[end - 1] === "/" || source[end - 1] === ".")
      ) {
        end--;
      }
      const specifier = source.slice(start, end);
      // Overlapping prefixes resolve to the first (longest) configured match.
      const path = resolveAlias(specifier, aliases);
      if (path !== undefined) {
        yield path;
      }
    }
  }
}

function harnessModules({ aliases, paths, sources }: HarnessSnapshot) {
  const files = new Map(paths.map((path, index) => [path, index]));
  const modules = new Map<number, Set<number>>();
  for (const [runner, source] of sources.entries()) {
    for (const candidate of aliasPaths(source, aliases)) {
      const path = resolveFile(candidate, files);
      if (path !== undefined) {
        const file = files.get(path)!;
        const runners = modules.get(file) ?? new Set<number>();
        runners.add(runner);
        modules.set(file, runners);
      }
    }
  }
  return {
    modules: Array.from(modules, ([file, runners]) => ({
      file,
      runners: [...runners],
    })),
  };
}

// Request one breadth-first layer at a time. A shared helper inherits the widest scope.
export function* runnerScripts(
  roots: RunnerRoot[],
  files: Set<string>,
  eligible: (path: string) => boolean,
): Generator<string[], RunnerScript[], string[][]> {
  const seen = new Set<string>();
  const scripts: RunnerScript[] = [];
  for (const scope of ["all", "integration"] as const) {
    let layer: PendingScript[] = roots.filter(
      (root) => root.scope === scope && !seen.has(root.path),
    );
    for (const root of layer) {
      seen.add(root.path);
    }
    while (layer.length) {
      const facts = yield layer.map((script) => script.path);
      const next: typeof layer = [];
      for (const [index, script] of layer.entries()) {
        const imports: string[] = [];
        for (const specifier of facts[index]) {
          if (!specifier.startsWith(".")) {
            imports.push(specifier);
            continue;
          }
          // Resolve before filtering: an excluded file can shadow a later candidate.
          const path = resolveFile(relativePath(script.path, specifier), files);
          if (path && !seen.has(path) && eligible(path)) {
            seen.add(path);
            next.push({
              path,
              scope,
              group: script.group,
              loadedBy: script.path,
            });
          }
        }
        scripts.push({ ...script, imports });
      }
      layer = next;
    }
  }
  return scripts;
}

interface RunnerConfig extends PackageConfig {
  aliases?: string[];
  builtins?: string[];
}

function importedPackage(specifier: string, config: RunnerConfig) {
  if (
    /^(?:[./]|node:)|:\/\//.test(specifier) ||
    config.aliases?.some((prefix) => specifier.startsWith(prefix))
  ) {
    return;
  }
  const [first, second] = specifier.split("/", 2);
  const name = first.startsWith("@")
    ? second === undefined
      ? undefined
      : `${first}/${second}`
    : first;
  return name !== undefined &&
    !(config.builtins?.includes(name) ?? isBuiltin(name))
    ? name
    : undefined;
}

export interface GraphSpec {
  specifier: string;
  root: boolean;
  type_only: boolean;
  data: [string, string] | null;
}

interface GraphSnapshot {
  aliases: Aliases;
  builtins: string[];
  entries: [path: string, module: { specs: GraphSpec[] } | null][];
}

type Resolution = {
  File?: number;
  Pkg?: number;
  Read?: number;
  DataDir?: number;
};

export function resolveGraph({ aliases, builtins, entries }: GraphSnapshot) {
  const files = new Map<string, number>();
  const directories = new Map<string, number[]>();
  for (const [index, [path]] of entries.entries()) {
    files.set(path, index);
    for (
      let slash = path.indexOf("/");
      slash !== -1;
      slash = path.indexOf("/", slash + 1)
    ) {
      const dir = path.slice(0, slash);
      const children = directories.get(dir) ?? [];
      children.push(index);
      directories.set(dir, children);
    }
  }
  const reads: string[] = [];
  const dataDirs: [string, string, string][] = [];
  const packages: string[] = [];
  const read = (path: string) => ({ Read: reads.push(path) - 1 });

  function resolve(
    from: string,
    { specifier: spec, root, data }: GraphSpec,
  ): Resolution {
    const relative =
      spec.startsWith("./") ||
      spec.startsWith("../") ||
      (data && (spec === "." || spec === ".."));
    const path = root
      ? spec
      : relative
        ? relativePath(from, spec)
        : resolveAlias(data ? `${spec}/` : spec, aliases);
    if (path === undefined) {
      const name =
        data || relative ? undefined : importedPackage(spec, { builtins });
      return name === undefined ? {} : { Pkg: packages.push(name) - 1 };
    }
    if (!data) {
      const file = resolveFile(path, files);
      if (file !== undefined) {
        // A path literal reads the file's contents without loading its imports.
        return root ? read(file) : { File: files.get(file)! };
      }
    }
    const dir = path.replace(/\/+$/, "");
    const children = directories.get(dir);
    if (!children) {
      return {};
    }
    if (data) {
      const [start, end] = data;
      const matches = (index: number) => {
        const name = entries[index][0].slice(dir.length + 1);
        return (
          entries[index][1] === null &&
          name.length >= start.length + end.length &&
          name.startsWith(start) &&
          name.endsWith(end)
        );
      };
      return dir.split("/").length >= 3 && children.some(matches)
        ? { DataDir: dataDirs.push([dir, start, end]) - 1 }
        : {};
    }
    // Large folders dominated by source files are usually path manipulation, not fixture reads.
    if (
      children.length > 30 &&
      children.filter((i) => entries[i][1] !== null).length * 2 >
        children.length
    ) {
      return {};
    }
    return read(dir);
  }

  const resolutions = entries.map(
    ([path, module]) => module?.specs.map((spec) => resolve(path, spec)) ?? [],
  );
  return { resolutions, packages, reads, dataDirs };
}

export function runnerImpact(
  config: RunnerConfig,
  impact: ReturnType<typeof dependencyImpact>,
  scripts: Iterable<RunnerScript>,
  changed: Set<string>,
) {
  const packages = new Map<
    string,
    { scope: RunnerScript["scope"]; reason: string }
  >();
  let runAll: string | undefined;
  let runAllIntegration: string | undefined;
  for (const script of scripts) {
    if (script.loadedBy && changed.has(script.path)) {
      const reason = `${script.group} (${script.loadedBy} loads ${script.path})`;
      if (script.scope === "all") {
        runAll ??= reason;
      } else {
        runAllIntegration ??= reason;
      }
    }
    for (const specifier of script.imports) {
      const name = importedPackage(specifier, config);
      if (name && !name.endsWith("/") && !packages.has(name)) {
        packages.set(name, {
          scope: script.scope,
          reason: `${script.group} package '${name}' (${script.path})`,
        });
      }
    }
  }
  if (process.env.RIPPLE_DEBUG !== undefined && impact.packages.length) {
    for (const reason of [...packages.values()]
      .map((entry) => entry.reason)
      .sort()) {
      console.error(reason);
    }
  }
  runAll ??= impact.runAll;
  for (const name of impact.packages) {
    if (config.toolchain?.includes(name)) {
      runAll ??= `toolchain package '${name}'`;
    }
    const runner = packages.get(name);
    if (runner?.scope === "all") {
      runAll ??= runner.reason;
    } else if (runner) {
      runAllIntegration ??= runner.reason;
    }
  }
  return { ...impact, runAll, runAllIntegration };
}

if (import.meta.main) {
  const lines = console[Symbol.asyncIterator]();
  const read = async () => {
    const line = await lines.next();
    if (!line.value) {
      // The snapshot reader reports the original error when it closes the pipe.
      process.exit(1);
    }
    return JSON.parse(line.value);
  };
  const { config, files, snapshot, changed, harness } = await read();
  if (harness) {
    console.log(JSON.stringify(harnessModules(harness)));
  } else {
    const impact = dependencyImpact(config, files);
    const targets = new Set<string>(snapshot.targets);
    const walk = runnerScripts(
      impact.packages.length || changed.length ? snapshot.roots : [],
      new Set(snapshot.paths),
      (path) => targets.has(path),
    );
    let batch = walk.next();
    while (!batch.done) {
      console.log(JSON.stringify(batch.value));
      batch = walk.next(await read());
    }
    console.log(
      JSON.stringify(
        runnerImpact(config, impact, batch.value, new Set(changed)),
      ),
    );
  }
}
