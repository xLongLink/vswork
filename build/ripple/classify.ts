/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface PathConfig {
  modules: string[];
  tests?: { unit?: string[]; integration?: string[]; runners?: string[] };
  runEverything?: Record<string, string[]>;
  runEveryIntegrationTest?: Record<string, string[]>;
}

// Bun folds duplicate keys. Give each occurrence a distinct prefix until we know
// whether it belongs to a fixed schema (reject duplicates) or a map (last wins).
function parseDocument(text: string): unknown {
  const tokens =
    /"(?:[^"\\]|\\[\s\S])*"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|[ \t\r\n]+|[\w.+-]+|./gu;
  const parts: string[] = [];
  let last = -1;
  let depth = 0;
  let emptyComma = false;
  for (const [token] of text.matchAll(tokens)) {
    if (/^[ \t\r\n]/.test(token) || token.startsWith("//")) {
      parts.push(token.startsWith("//") ? token.replaceAll("\r", " ") : token);
      continue;
    }
    if (token.startsWith("/*")) {
      if (token.slice(2).endsWith("*/")) {
        parts.push(token);
      }
      continue;
    }
    // Bun otherwise accepts trailing documents, single quotes and JavaScript escapes.
    if (last >= 0 && depth === 0) {
      throw new SyntaxError("trailing characters");
    }
    const previous = parts[last];
    if (token === "{" || token === "[") {
      depth++;
    } else if (token === "}" || token === "]") {
      if (emptyComma) {
        parts[last] = "";
      }
      depth--;
    } else if (token === ":" && previous?.startsWith('"')) {
      parts[last] = '"' + last + ":" + previous.slice(1);
    } else if (token === `'` || token === '"' || !token.trim()) {
      throw new SyntaxError("Invalid JSON token");
    } else if (
      token.startsWith('"') &&
      token.includes("\\") &&
      !JSON.parse(token).isWellFormed()
    ) {
      throw new SyntaxError("Invalid Unicode escape");
    }
    emptyComma = token === "," && (previous === "[" || previous === "{");
    last = parts.push(token) - 1;
  }
  return Bun.JSONC.parse(parts.join(""));
}

function entries(value: unknown, name: string): [string, unknown][] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${name}: expected a map`);
  }
  return Object.entries(value).map(([key, item]) => [
    key.slice(key.indexOf(":") + 1),
    item,
  ]);
}

function fields(value: unknown, name: string, keys: string[]) {
  const result: Record<string, unknown> = Object.create(null);
  // Serde also accepted structs as positional sequences in field order.
  if (Array.isArray(value)) {
    if (value.length > keys.length) {
      throw new TypeError(`${name}: too many fields`);
    }
    for (const [index, item] of value.entries()) {
      result[keys[index]] = item;
    }
    return result;
  }
  for (const [key, item] of entries(value, name)) {
    if (!keys.includes(key)) {
      throw new TypeError(`unknown field \`${key}\` in ${name}`);
    }
    if (Object.hasOwn(result, key)) {
      throw new TypeError(`duplicate field \`${key}\` in ${name}`);
    }
    result[key] = item;
  }
  return result;
}

function strings(value: unknown = [], name: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new TypeError(`${name}: expected an array of strings`);
  }
  return value;
}

export function parseConfig(text: string) {
  const file = fields(parseDocument(text), "configuration", [
    "modules",
    "pathAliases",
    "tests",
    "runEverything",
    "runEveryIntegrationTest",
    "packages",
    "injectedGlobals",
    "pure",
    "implicitMethods",
    "moduleLoaders",
  ]);
  if (file.modules === undefined) {
    throw new TypeError("missing field `modules`");
  }
  function lists(name: string, keys: string[]) {
    const values = fields(
      file[name] === undefined ? {} : file[name],
      name,
      keys,
    );
    return Object.fromEntries(
      keys.map((key) => [key, strings(values[key], `${name}.${key}`)]),
    );
  }
  function map<T>(
    name: string,
    validate: (value: unknown, path: string) => T,
  ): Record<string, T> {
    const items = entries(file[name] === undefined ? {} : file[name], name);
    return Object.fromEntries(
      items.map(([key, value]) => [key, validate(value, `${name}.${key}`)]),
    );
  }
  function stringValue(value: unknown, name: string) {
    if (typeof value !== "string") {
      throw new TypeError(`${name}: expected a string`);
    }
    return value;
  }
  return {
    modules: strings(file.modules, "modules"),
    pathAliases: map("pathAliases", stringValue),
    tests: lists("tests", ["unit", "integration", "runners"]),
    runEverything: map("runEverything", strings),
    runEveryIntegrationTest: map("runEveryIntegrationTest", strings),
    packages: lists("packages", ["toolchain", "testScripts", "ignoredFields"]),
    injectedGlobals: map("injectedGlobals", stringValue),
    pure: lists("pure", ["functions", "objects"]),
    implicitMethods: strings(file.implicitMethods, "implicitMethods"),
    moduleLoaders: strings(file.moduleLoaders, "moduleLoaders"),
  };
}

function compare(a: string, b: string) {
  return Buffer.from(a).compare(Buffer.from(b));
}

// Bun.Glob accepts malformed patterns as non-matches. Reject them before selecting tests.
function compile(pattern: string) {
  const source = pattern.startsWith("!") ? pattern.slice(1) : pattern;
  function invalid(reason: string): never {
    throw new Error(`invalid glob pattern '${pattern}'`, {
      cause: `error parsing glob '${source}': ${reason}`,
    });
  }
  let glob = "";
  const groups: string[][] = [];
  const chars = [...source];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (c === "\\") {
      if (++i === chars.length) {
        invalid(`dangling '\\'`);
      }
      glob += c + chars[i];
    } else if (c === "*") {
      const start = i;
      while (chars[i + 1] === "*") {
        i++;
      }
      const recursive =
        i === start + 1 &&
        (!glob || glob.endsWith("/")) &&
        (chars[i + 1] === "/" ||
          i + 1 === chars.length ||
          (glob && /[,}]/.test(chars[i + 1])));
      glob += recursive ? "**" : "*";
    } else if (c === "[") {
      glob += "[";
      if (chars[i + 1] === "^" || chars[i + 1] === "!") {
        glob += chars[++i];
      }
      // A leading ] is a literal. In chained ranges the last endpoint wins.
      do {
        const low = chars[++i];
        glob += low;
        let high: string | undefined;
        while (chars[i + 1] === "-" && chars[i + 2] && chars[i + 2] !== "]") {
          i += 2;
          high = chars[i];
          if (low.codePointAt(0)! > high.codePointAt(0)!) {
            invalid(`invalid range; '${low}' > '${high}'`);
          }
        }
        if (high) {
          glob += "-" + high;
        }
      } while (i + 1 < chars.length && chars[i + 1] !== "]");
      if (++i >= chars.length) {
        invalid(`unclosed character class; missing ']'`);
      }
      glob += "]";
    } else if (c === "{") {
      groups.push([glob]);
      glob = "";
    } else if ((c === "," && groups.length) || c === "}") {
      const group = groups.at(-1);
      if (!group) {
        invalid(
          `unopened alternate group; missing '{' (maybe escape '}' with '[}]'?)`,
        );
      }
      if (glob) {
        group.push(glob);
      }
      glob = "";
      if (c === "}") {
        groups.pop();
        const prefix = group.shift()!;
        glob =
          prefix +
          (group.length > 1 ? `{${group.join(",")}}` : (group[0] ?? ""));
      }
    } else {
      glob += c;
    }
  }
  if (groups.length) {
    invalid(
      `unclosed alternate group; missing '}' (maybe escape '{' with '[{]'?)`,
    );
  }
  if (glob.startsWith("!")) {
    glob = "\\" + glob;
  }
  // Ripple's ? and character classes consume one UTF-8 byte.
  if (glob.includes("?") || glob.includes("[")) {
    const bytes = (text: string) => Buffer.from(text).toString("latin1");
    const matcher = new Bun.Glob(bytes(glob));
    return (path: string) => matcher.match(bytes(path));
  }
  const matcher = new Bun.Glob(glob);
  return (path: string) => matcher.match(path);
}

function patterns(globs: string[] = []) {
  const include: ReturnType<typeof compile>[] = [];
  const exclude: ReturnType<typeof compile>[] = [];
  for (const glob of globs) {
    (glob.startsWith("!") ? exclude : include).push(compile(glob));
  }
  const excludes = (file: string) => exclude.some((match) => match(file));
  return {
    matches: (file: string) =>
      include.some((match) => match(file)) && !excludes(file),
    excludes,
  };
}

function triggers(groups: Record<string, string[]> = {}) {
  const ordered = Object.keys(groups)
    .sort(compare)
    .map((reason) => ({ reason, ...patterns(groups[reason]) }));
  return {
    reason: (file: string) =>
      ordered.find((group) => group.matches(file))?.reason,
    excludes: (file: string) => ordered.some((group) => group.excludes(file)),
  };
}

export function classifier(config: PathConfig) {
  const modules = patterns(config.modules);
  const unit = patterns(config.tests?.unit);
  const integration = patterns(config.tests?.integration);
  const runners = patterns(config.tests?.runners);
  const all = triggers(config.runEverything);
  const suite = triggers(config.runEveryIntegrationTest);
  const isModule = (file: string) =>
    !/\.d\.[cm]?ts$/.test(file) && modules.matches(file);
  const excluded = (file: string) => all.excludes(file) || suite.excludes(file);
  function classify(file: string) {
    const role = !isModule(file)
      ? "Asset"
      : unit.matches(file)
        ? "UnitTest"
        : integration.matches(file)
          ? "IntegrationTest"
          : "Module";
    return [
      role,
      runners.matches(file),
      all.reason(file),
      suite.reason(file),
      excluded(file),
    ] as const;
  }
  return { classify, isModule, runEverything: all.reason, excluded };
}

type Reports = typeof import("./planOutput.ts");

export async function serve(
  dispatch: (args: string[]) => unknown,
  { preparePlan, affectedReport }: Reports,
  parser: typeof import("./runner.ts").runnerParser,
) {
  let classify: ReturnType<typeof classifier>["classify"] | undefined;
  let scan: ReturnType<typeof parser> | undefined;
  // The caller waits for a reply before sending the next batch.
  let chunks: Uint8Array[] = [];
  for await (const chunk of Bun.stdin.stream()) {
    chunks.push(chunk);
    if (chunk.at(-1) !== 10) {
      continue;
    }
    const input:
      | string
      | string[]
      | (import("./planOutput.ts").ReportInput & { runners?: never })
      | import("./runner.ts").RunnerInput = JSON.parse(
      Buffer.concat(chunks).toString(),
    );
    chunks = [];
    if (Array.isArray(input)) {
      if (classify) {
        console.log(JSON.stringify(input.map(classify)));
      } else {
        try {
          console.log(JSON.stringify({ Ok: dispatch(input) }));
        } catch (error) {
          console.log(JSON.stringify({ Err: error.message }));
        }
      }
    } else if (typeof input === "object") {
      if (input.runners) {
        console.log(JSON.stringify(scan!(input)));
        continue;
      }
      if (input.affected) {
        console.log(JSON.stringify(affectedReport(input, input.affected)));
        continue;
      }
      const output = preparePlan(input);
      console.log(
        JSON.stringify([output.json, output.reason, output.integrationReason]),
      );
      try {
        output.write(process.env);
        console.log("null");
      } catch (error) {
        if (typeof error.errno !== "number") {
          throw error;
        }
        console.log(Math.abs(error.errno));
      }
    } else {
      try {
        const config = parseConfig(input);
        const prefixes = Object.keys(config.pathAliases);
        scan = parser(
          prefixes,
          config.moduleLoaders,
          process.env.RIPPLE_PARSER!,
        );
        classify = classifier(config).classify;
        const aliases = Object.entries(config.pathAliases).sort(
          ([a], [b]) =>
            Buffer.byteLength(b) - Buffer.byteLength(a) || compare(a, b),
        );
        const injectedGlobals = Object.entries(config.injectedGlobals).sort(
          ([a], [b]) => compare(a, b),
        );
        const pure = {
          functions: [
            "Symbol",
            "Number",
            "String",
            "Boolean",
            "parseInt",
            "parseFloat",
            ...config.pure.functions,
          ],
          objects: [
            "Object",
            "Math",
            "JSON",
            "Array",
            "Number",
            "String",
            "Date",
            ...config.pure.objects,
          ],
          mutators: [
            "assign",
            "defineProperty",
            "defineProperties",
            "setPrototypeOf",
            "freeze",
            "seal",
            "preventExtensions",
          ],
        };
        console.log(
          JSON.stringify({
            Ok: {
              modulePolicy: JSON.stringify({
                aliases: prefixes,
                loaders: config.moduleLoaders,
                globals: Object.keys(config.injectedGlobals),
                pure,
              }),
              aliases,
              injectedGlobals,
              ...config.packages,
              pure,
              implicitMethods: config.implicitMethods,
              moduleLoaders: config.moduleLoaders,
            },
          }),
        );
      } catch (error) {
        if (!(error instanceof Error)) {
          throw error;
        }
        console.log(JSON.stringify({ Err: [error.message, error.cause] }));
      }
    }
  }
}
