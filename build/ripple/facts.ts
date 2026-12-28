/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExportTarget, Heritage, Origin, Reference } from "./graph.ts";

type MemberKind =
  | "Enum"
  | "ImplicitEnum"
  | "DynamicEnum"
  | "Object"
  | "SpreadOrComputed"
  | { Wrapper: string | null }
  | "Namespace"
  | "Static"
  | "StaticField"
  | "Instance";
export type Member = [
  start: number,
  end: number,
  name: string,
  kind: MemberKind,
];
type Statement =
  | "Skip"
  | "Init"
  | "ExportList"
  | {
      Decl: [names: string[], exported: boolean, members: Member[]];
      ReExports?: never;
    }
  | { ReExports: [string, ExportTarget][]; Decl?: never };

interface Layout {
  statements: [
    start: number,
    end: number,
    owner: "Skip" | "Init" | "ExportList" | { Decl: number },
  ][];
  members: [start: number, end: number, decl: number, kind: MemberKind][];
  declarations: (
    | { Root: string[]; Member?: never }
    | {
        Member: [parent: number, name: string, instance: boolean];
        Root?: never;
      }
  )[];
  exports: [string, ExportTarget][];
}

interface ScopeInput {
  statements: [start: number, end: number, statement: Statement][];
  symbols: [
    id: number,
    name: string | null,
    binding: number | null,
    positions: number[],
    references: [position: number, member: string | null][],
  ][];
  receivers: [position: number, property: string | null][];
  local_exports: [string, string][];
}

type Base =
  | "Value"
  | "Unknown"
  | { Symbol: number; Global?: never }
  | { Global: string; Symbol?: never };
export type Root = [
  base: Base,
  property: string | null,
  direct: boolean,
  indirect: boolean,
];
type Context =
  | "Field"
  | "Decorator"
  | { Function: [immediate: boolean, argument: boolean]; Guard?: never }
  | { Guard: string; Function?: never };
type Operation =
  | { kind: "Read"; symbol: number; value: boolean; argument: boolean }
  | {
      kind: "Call";
      callee: Root;
      name: string | null;
      method: string | null;
      receiver: Root | null;
      member: ["This" | { Symbol: number }, string] | null;
      literal: boolean;
      arguments: (Root | null)[];
    }
  | { kind: "New"; callee: Root; arguments: (Root | null)[] }
  | { kind: "Assign"; symbol: number | null }
  | { kind: "Write"; object: Root }
  | { kind: "Private"; object: Root }
  | { kind: "Delete"; object: Root | null }
  | { kind: "Extends"; base: Root }
  | { kind: "Tag"; tag: Root }
  | { kind: "Await" | "Import" | "Decorator" | "StaticBlock" | "OtherWrite" };

export interface Syntax {
  scope: ScopeInput;
  globals: [number, string][];
  paths: [number, string][];
  aliases: string[];
  types: [string, Origin[]][];
  classes: [
    number,
    Origin[],
    [Origin, [number, string | null] | null] | null,
  ][];
  segments: string[];
  uses: [number, string][];
  pure: { functions: string[]; objects: string[]; mutators: string[] };

  specs: string[];
  bindings: {
    spec: number;
    imported: "Namespace" | "Default" | { Named: string };
  }[];
  pending_imports: [number, number[]][];
  stars: number[];
  contexts: [parent: number, context: Context][];
  variables: [
    symbol: number,
    variable: boolean,
    mutable: boolean,
    callable: boolean,
  ][];
  false_consts: string[];
  operations: [start: number, end: number, context: number, op: Operation][];
  debug: boolean;
  source_size: number;
  node_offset: number;
  excluded: [number, number][];
}

const bytes = (s: string) => Buffer.from(s);
const hash = (data: Uint8Array) => Bun.hash.xxHash3(data);
const nameId = (name: string) => hash(bytes(name)) | 1n;
const byId = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

function littleEndian(value: bigint) {
  const data = Buffer.allocUnsafe(8);
  data.writeBigUInt64LE(value);
  return data;
}

// Match the ordering of the semantic frontend, including UTF-8 byte ordering.
function compare(a: string, b: string) {
  return a === b ? 0 : bytes(a).compare(bytes(b));
}

function compareRefs(a: Reference, b: Reference) {
  if (a.Local !== undefined) {
    return b.Local !== undefined ? a.Local - b.Local : -1;
  }
  if (b.Local !== undefined) {
    return 1;
  }
  if (a.Import !== undefined) {
    if (b.Import === undefined) {
      return -1;
    }
    const x = a.Import;
    const y = b.Import;
    return (
      x.binding - y.binding ||
      (x.member === y.member
        ? 0
        : x.member === null
          ? -1
          : y.member === null
            ? 1
            : compare(x.member, y.member))
    );
  }
  if (b.Import !== undefined) {
    return 1;
  }
  if (a.All !== undefined) {
    return b.All !== undefined ? a.All - b.All : -1;
  }
  return b.Global !== undefined ? compare(a.Global!, b.Global) : 1;
}

const PURE_GLOBALS = new Set([
  "Symbol",
  "Object",
  "Math",
  "JSON",
  "Array",
  "Number",
  "String",
  "Boolean",
  "BigInt",
  "Date",
  "RegExp",
  "Promise",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Error",
  "TypeError",
  "parseInt",
  "parseFloat",
  "isNaN",
  "isFinite",
  "encodeURIComponent",
  "decodeURIComponent",
  "Intl",
  "TextEncoder",
  "TextDecoder",
  "URL",
  "URLSearchParams",
  "Uint8Array",
  "Uint16Array",
  "Uint32Array",
  "Int32Array",
  "Float64Array",
  "ArrayBuffer",
  "DataView",
  "console",
  "crypto",
  "performance",
]);
const PURE_METHODS = new Set([
  "bind",
  "indexOf",
  "lastIndexOf",
  "includes",
  "startsWith",
  "endsWith",
  "slice",
  "substring",
  "substr",
  "split",
  "join",
  "map",
  "filter",
  "find",
  "findIndex",
  "some",
  "every",
  "reduce",
  "concat",
  "toString",
  "toLowerCase",
  "toUpperCase",
  "trim",
  "trimStart",
  "trimEnd",
  "replace",
  "replaceAll",
  "match",
  "matchAll",
  "test",
  "exec",
  "charCodeAt",
  "codePointAt",
  "charAt",
  "padStart",
  "padEnd",
  "repeat",
  "keys",
  "values",
  "entries",
  "has",
  "get",
  "at",
  "flat",
  "flatMap",
  "localeCompare",
  "normalize",
  "toFixed",
  "getTime",
  "now",
  "randomUUID",
  "getRandomValues",
  "fromCharCode",
  "isArray",
  "freeze",
]);

function effects(
  s: Syntax,
  {
    refs,
    children,
    spans,
    members,
    symbols,
    imports,
    declarations,
  }: BoundScope,
) {
  const decls = declarations;
  const { starts, ranges, index } = spans;
  const deferred = [false];
  for (const [parent, context] of s.contexts) {
    deferred.push(
      deferred[parent] ||
        typeof context === "string" ||
        (context.Function
          ? !context.Function.some(Boolean)
          : s.false_consts.includes(context.Guard)),
    );
  }
  const variables = new Map(
    s.variables.map(([id, variable, mutable, callable]) => [
      id,
      { variable, mutable, callable },
    ]),
  );
  const escaping = decls.map(() => false);
  const pinned = decls.map(() => false);
  const calls: number[][] = decls.map(() => []);
  const load_calls: [number, number[] | null][] = [];
  const mutated_by: number[][] = decls.map(() => []);
  const writes: [number, number][] = [];
  const state_reads: [number, number, number[]][] = [];
  const order_pos = decls.map(() => 0xffffffff);
  const trace: [number, number][] = [];
  let global = false;

  // Direct calls depend on the local function. A write through a global is observable
  // even when calling that global is pure, unless it writes to the result of a call.
  function escape(
    [base, , direct, indirect]: Root,
    write = false,
  ): boolean | number {
    if (typeof base === "string") {
      return base === "Unknown";
    }
    if (base.Global !== undefined) {
      return (write && !indirect) || !PURE_GLOBALS.has(base.Global);
    }
    return imports.has(base.Symbol) || (direct && base.Symbol);
  }
  function methods(
    parent: number,
    member: Extract<Operation, { kind: "Call" }>["member"],
  ) {
    const targets: number[] = [];
    if (member) {
      const [receiver, name] = member;
      if (receiver === "This" && parent) {
        for (const child of children[parent]) {
          const m = declarations[child].Member;
          if (m?.[2] && m[1] === name) {
            targets.push(child);
          }
        }
      }
      for (const d of receiver === "This"
        ? [parent]
        : (symbols.get(receiver.Symbol) ?? [])) {
        const target = members[d].get(name);
        if (target !== undefined) {
          targets.push(target);
        }
      }
    }
    return targets;
  }
  for (const [pos, end, context, op] of s.operations) {
    const later = deferred[context] || op.kind === "Extends";
    if (later && op.kind === "Read") {
      continue;
    }
    const range = ranges[index(pos)];
    if (!range || range[1] === null || range[2] === null) {
      continue;
    }
    const [, owner, node] = range;
    function mutate(state: number) {
      if (later) {
        mutated_by[node].push(state);
      } else if (state !== node) {
        writes.push([state, node]);
      }
    }
    function change(root: Root | null) {
      if (
        !root ||
        typeof root[0] === "string" ||
        root[0].Symbol === undefined
      ) {
        return;
      }
      const sym = root[0].Symbol;
      const name = root[1];
      for (const d of symbols.get(sym) ?? []) {
        const member = name === null ? undefined : members[d].get(name);
        if (member !== undefined) {
          mutate(member);
        } else if (variables.get(sym)?.variable) {
          mutate(d);
        }
      }
    }
    let effect: boolean | number = false;
    let relevant = true;
    switch (op.kind) {
      case "Read": {
        if (!symbols.has(op.symbol)) {
          continue;
        }
        const flags = variables.get(op.symbol)!;
        relevant = flags.mutable;
        if (op.value && !flags.mutable) {
          state_reads.push([node, pos, symbols.get(op.symbol)!]);
        }
        if (op.value && op.argument && flags.callable) {
          effect = op.symbol;
        }
        break;
      }
      case "Call": {
        const changesObject =
          op.method !== null && s.pure.mutators.includes(op.method);
        const pure =
          op.name !== null &&
          (op.method === null
            ? s.pure.functions.includes(op.name)
            : !changesObject && s.pure.objects.includes(op.name));
        const mutator = op.name === "Object" && changesObject && !op.literal;
        relevant =
          mutator || (!pure && !(op.method && PURE_METHODS.has(op.method)));
        if (mutator) {
          const first = op.arguments[0];
          if (first) {
            change(first);
            effect = escape(first, true) === true;
          }
        } else if (relevant) {
          change(op.receiver);
          for (const arg of op.arguments) {
            change(arg);
          }
          effect = escape(op.callee);
        }
        if (!pure && op.member) {
          const targets = methods(owner, op.member);
          if (targets.length) {
            if (later) {
              calls[node].push(...targets);
            } else {
              load_calls.push([owner, targets]);
            }
            effect = false;
          }
        }
        break;
      }
      case "New":
        effect = escape(op.callee);
        if (effect !== false) {
          for (const arg of op.arguments) {
            change(arg);
          }
        }
        break;
      case "Assign":
        effect = op.symbol === null;
        if (op.symbol !== null) {
          symbols.get(op.symbol)?.forEach(mutate);
        }
        break;
      case "Write":
        change(op.object);
        effect = escape(op.object, true);
        break;
      case "Private":
      case "Delete":
        change(op.object);
        effect = true;
        break;
      case "Extends":
        effect = escape(op.base);
        break;
      case "Tag":
        effect = escape(op.tag);
        break;
      case "Import":
        relevant = false;
        effect = true;
        break;
      case "Await":
      case "OtherWrite":
        effect = true;
        break;
      case "Decorator":
      case "StaticBlock":
        effect = !later;
        break;
    }
    if (!later && relevant && node) {
      order_pos[node] = Math.min(order_pos[node], pos);
    }
    if (typeof effect === "number") {
      const targets = symbols.get(effect);
      if (!later) {
        load_calls.push([owner, targets ?? null]);
      } else if (targets) {
        calls[node].push(...targets);
      } else {
        escaping[node] = true;
      }
    } else if (effect && later) {
      escaping[node] = true;
    } else if (effect) {
      global = true;
      if (owner) {
        pinned[owner] = true;
      }
      if (s.debug) {
        trace.push([pos, end]);
      }
    }
  }
  const callers: number[][] = decls.map(() => []);
  const stack: number[] = [];
  for (const [i, callees] of calls.entries()) {
    if (escaping[i]) {
      stack.push(i);
    }
    for (const t of callees) {
      callers[t].push(i);
    }
  }
  while (stack.length) {
    for (const caller of callers[stack.pop()!]) {
      if (!escaping[caller]) {
        escaping[caller] = true;
        stack.push(caller);
      }
    }
  }
  for (const [owner, callees] of load_calls) {
    if (!callees || callees.some((t) => escaping[t])) {
      global = true;
      if (owner) {
        pinned[owner] = true;
      }
    }
    const seen = new Set(callees);
    for (const d of seen) {
      for (const state of mutated_by[d]) {
        if (state !== owner) {
          writes.push([state, owner]);
        }
      }
      for (const t of calls[d]) {
        seen.add(t);
      }
    }
  }
  const written = new Set<number>();
  for (const [state, writer] of writes) {
    written.add(state);
    if (writer) {
      order_pos[writer] = Math.min(order_pos[writer], starts[writer]);
    }
    for (const target of [state, ...children[state]]) {
      if (target !== writer) {
        refs[target].push({ Local: writer });
      }
    }
  }
  for (const [d, pos, locals] of state_reads) {
    if (
      d &&
      locals.some(
        (t) => written.has(t) || children[t].some((c) => written.has(c)),
      )
    ) {
      order_pos[d] = Math.min(order_pos[d], pos);
    }
  }
  return { global, order_pos, trace, pinned };
}

function heritage(s: Syntax, { imports, symbols, statements }: BoundScope) {
  function resolve(origin: Origin): Origin {
    if (origin !== "External" && origin.Import) {
      const path = s.specs[origin.Import.spec];
      if (
        !path.startsWith(".") &&
        !s.aliases.some((prefix) => path.startsWith(prefix))
      ) {
        return "External";
      }
    }
    return origin;
  }
  const types = new Map<string, Origin[]>();
  for (const [name, origins] of s.types) {
    const merged = types.get(name) ?? [];
    for (const origin of origins) {
      merged.push(resolve(origin));
    }
    types.set(name, merged);
  }
  const classes: [number, Heritage[]][] = [];
  for (const [statement, interfaces, parent] of s.classes) {
    const owner = statements[statement][2];
    if (typeof owner !== "object") {
      continue;
    }
    const seen = new Set<string>();
    const result: Heritage[] = [];
    function visit(origin: Origin) {
      if (origin === "External") {
        result.push(origin);
      } else if (origin.Import) {
        result.push({ Interface: origin.Import });
      } else if (origin.Local !== undefined && !seen.has(origin.Local)) {
        seen.add(origin.Local);
        types.get(origin.Local)?.forEach(visit);
      }
    }
    for (const origin of interfaces) {
      visit(resolve(origin));
    }
    if (parent) {
      const [origin, target] = parent;
      let ref: Reference | undefined;
      if (target) {
        const [id, member] = target;
        const binding = imports.get(id);
        const local = symbols.get(id)?.[0];
        if (binding !== undefined) {
          ref = { Import: { binding, member } };
        } else if (local !== undefined) {
          ref = { Local: local };
        }
      }
      result.push(
        !ref || resolve(origin) === "External" ? "External" : { Super: ref },
      );
    }
    classes.push([owner.Decl, result]);
  }
  return { types: [...types].sort(([a], [b]) => compare(a, b)), classes };
}

function uniqueKey(counts: Map<string, number>, name: string) {
  const count = counts.get(name) ?? 0;
  counts.set(name, count + 1);
  return count ? `${name}#${count}` : name;
}

function firstMember(children: Member[], pure: Syntax["pure"]) {
  let first = 0;
  for (let i = 0; i < children.length; i++) {
    const [, , name, kind] = children[i];
    if (kind === "DynamicEnum") {
      return children.length;
    }
    if (kind === "SpreadOrComputed") {
      // Earlier properties can be overwritten, so they stay with the object.
      first = i + 1;
    } else if (typeof kind === "object") {
      const method = kind.Wrapper;
      if (
        method === null
          ? !pure.functions.includes(name)
          : name !== "Object" &&
            (!pure.objects.includes(name) || pure.mutators.includes(method))
      ) {
        return children.length;
      }
      first = i + 1;
    }
  }
  return first;
}

function layout(input: ScopeInput, pure: Syntax["pure"]): Layout {
  const declarations: Layout["declarations"] = [{ Root: ["<init>"] }];
  const members: Layout["members"] = [];
  const statements: Layout["statements"] = [];
  const exports: Layout["exports"] = [];
  for (const [start, end, statement] of input.statements) {
    if (typeof statement === "string") {
      statements.push([start, end, statement]);
    } else if (statement.ReExports) {
      statements.push([start, end, "Skip"]);
      for (const entry of statement.ReExports) {
        exports.push(entry);
      }
    } else {
      const [names, exported, children] = statement.Decl;
      const parent = declarations.length;
      statements.push([start, end, { Decl: parent }]);
      declarations.push({ Root: names });
      if (exported) {
        for (const name of names) {
          exports.push([name, { Local: parent }]);
        }
      }
      for (let i = firstMember(children, pure); i < children.length; i++) {
        const [from, to, name, kind] = children[i];
        members.push([from, to, declarations.length, kind]);
        declarations.push({ Member: [parent, name, kind === "Instance"] });
      }
    }
  }
  return { statements, members, declarations, exports };
}

function ownership({ statements, members, declarations }: Layout) {
  const starts = declarations.map(() => 0);
  const boundaries: number[] = [];
  const receivers = new Set<number>();
  const ordered = new Set<number>();
  const enums: [number, number | null][] = [];
  const runtime: [start: number, declaration: number][] = [];
  for (const [start, end, owner] of statements) {
    boundaries.push(start, end);
    if (typeof owner === "object") {
      starts[owner.Decl] = start;
      runtime.push([start, owner.Decl]);
    } else if (owner === "Init") {
      runtime.push([start, 0]);
    }
  }
  let previous: number | null = null;
  members.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  for (const [start, end, d, kind] of members) {
    boundaries.push(start, end);
    starts[d] = start;
    if (kind !== "Static" && kind !== "Instance") {
      ordered.add(d);
    }
    if (kind === "Object" || kind === "Static" || kind === "StaticField") {
      receivers.add(d);
    }
    if (kind === "ImplicitEnum") {
      enums.push([d, previous]);
    }
    previous = kind === "Enum" || kind === "ImplicitEnum" ? d : null;
  }
  // Effects use the enclosing statement at load time and the member for deferred calls.
  const ranges: [
    start: number,
    statement: number | null,
    node: number | null,
  ][] = [];
  const exportRanges = new Set<number>();
  let i = -1;
  let j = -1;
  for (const pos of boundaries.sort((a, b) => a - b)) {
    if (ranges.at(-1)?.[0] === pos) {
      continue;
    }
    while (i + 1 < statements.length && statements[i + 1][0] <= pos) {
      i++;
    }
    while (j + 1 < members.length && members[j + 1][0] <= pos) {
      j++;
    }
    const owner = i >= 0 && pos < statements[i][1] ? statements[i][2] : "Skip";
    const statement =
      typeof owner === "object" ? owner.Decl : owner === "Init" ? 0 : null;
    if (owner === "ExportList") {
      exportRanges.add(ranges.length);
    }
    ranges.push([
      pos,
      statement,
      j >= 0 && pos < members[j][1] ? members[j][2] : statement,
    ]);
  }
  function index(pos: number) {
    let lo = 0;
    let hi = ranges.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ranges[mid][0] <= pos) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo - 1;
  }
  return {
    ranges,
    index,
    starts,
    receivers,
    exportRanges,
    ordered,
    enums,
    runtime,
  };
}

function bind(source: ScopeInput, pure: Syntax["pure"]) {
  const input = layout(source, pure);
  const spans = ownership(input);
  const { ranges, index } = spans;
  const roots = new Map<string, number>();
  const keys: string[] = [];
  const members = input.declarations.map(() => new Map<string, number>());
  const children: number[][] = input.declarations.map(() => []);
  const refs: Reference[][] = input.declarations.map(() => []);
  const gates = input.declarations.map(() => 0n);
  const counts = new Map<string, number>();
  for (const [i, declaration] of input.declarations.entries()) {
    if (declaration.Root) {
      keys.push(
        uniqueKey(
          roots,
          declaration.Root.length ? declaration.Root.join(",") : "<anonymous>",
        ),
      );
      counts.clear();
      continue;
    }
    const [parent, name, instance] = declaration.Member;
    keys.push(
      uniqueKey(
        counts,
        `${keys[parent]}${instance ? ".prototype" : ""}.${name}`,
      ),
    );
    children[parent].push(i);
    if (instance) {
      gates[i] = nameId(name);
    } else {
      const first = members[parent].get(name);
      if (first === undefined) {
        members[parent].set(name, i);
      } else {
        // Accessor pairs resolve through their first declaration.
        refs[first].push({ Local: i });
      }
    }
  }
  function localRef(src: number, local: number, member: string | null) {
    const target =
      member === null ? local : (members[local].get(member) ?? local);
    if (src !== target) {
      refs[src].push({ Local: target });
    }
  }
  for (const [pos, property] of source.receivers) {
    const src = ranges[index(pos)]?.[2] ?? null;
    if (src === null || !spans.receivers.has(src)) {
      continue;
    }
    const declaration = input.declarations[src];
    if (declaration.Member) {
      localRef(src, declaration.Member[0], property);
    }
  }
  const used = new Set<number>();
  const byName = new Map<string, ExportTarget[]>();
  const symbols = new Map<number, number[]>();
  const imports = new Map<number, number>();
  for (const [id, name, binding, positions, references] of source.symbols) {
    const targets: number[] = [];
    if (binding === null) {
      for (const pos of positions) {
        const d = ranges[index(pos)]?.[name === null ? 2 : 1] ?? null;
        if (d !== null && !targets.includes(d)) {
          targets.push(d);
        }
      }
    }
    if (name !== null && (binding !== null || targets.length)) {
      byName.set(
        name,
        binding === null
          ? targets.map((Local) => ({ Local }))
          : [{ Binding: binding }],
      );
    }
    for (const [pos, member] of references) {
      const range = index(pos);
      const src = ranges[range]?.[2] ?? null;
      if (src === null) {
        if (binding !== null && spans.exportRanges.has(range)) {
          used.add(binding);
        }
        continue;
      }
      if (binding !== null) {
        used.add(binding);
        refs[src].push({ Import: { binding, member } });
      } else {
        for (const local of targets) {
          localRef(src, local, member);
        }
      }
    }
    if (targets.length) {
      symbols.set(id, targets);
    } else if (binding !== null) {
      imports.set(id, binding);
    }
  }
  for (const [exported, local] of source.local_exports) {
    for (const target of byName.get(local) ?? []) {
      input.exports.push([exported, target]);
    }
  }
  return {
    spans,
    keys,
    children,
    gates,
    refs,
    used,
    symbols,
    imports,
    members,
    declarations: input.declarations,
    statements: input.statements,
    targets: input.exports.sort(([a], [b]) => compare(a, b)),
  };
}

type BoundScope = ReturnType<typeof bind>;

class DeclarationBytes {
  private buffer = Buffer.allocUnsafe(128);
  length = 0;

  private reserve(size: number) {
    if (this.length + size > this.buffer.length) {
      const next = Buffer.allocUnsafe(
        Math.max(this.length + size, this.buffer.length * 2),
      );
      next.set(this.buffer);
      this.buffer = next;
    }
  }

  append(data: Buffer, start: number, size: number) {
    this.reserve(size);
    this.length += data.copy(this.buffer, this.length, start, start + size);
  }

  push(byte: number) {
    this.reserve(1);
    this.buffer[this.length++] = byte;
  }

  view(start = 0) {
    return this.buffer.subarray(start, this.length);
  }
}

function syntaxBytes(
  s: Syntax,
  data: Buffer,
  { ranges, index, ordered, runtime }: BoundScope["spans"],
  keys: string[],
) {
  const content = keys.map(() => new DeclarationBytes());
  const initializers: bigint[] = [];
  let offset = s.source_size;
  let pos = 0;
  let range = -1;
  let excluded = 0;
  function uint() {
    if (data[offset] < 128) {
      return data[offset++];
    }
    let value = 0;
    for (let shift = 0; shift <= 28 && offset < data.length; shift += 7) {
      const byte = data[offset++];
      value |= (byte & 127) << shift;
      if (byte < 128) {
        return value >>> 0;
      }
    }
    throw new Error("Invalid syntax offset");
  }
  function owner() {
    const delta = uint();
    const step = (delta >>> 1) ^ -(delta & 1);
    pos += step;
    if (step < 0) {
      range = index(pos);
      while (excluded && s.excluded[excluded - 1][1] > pos) {
        excluded--;
      }
    }
    while (excluded < s.excluded.length && s.excluded[excluded][1] <= pos) {
      excluded++;
    }
    if (excluded < s.excluded.length && s.excluded[excluded][0] <= pos) {
      return null;
    }
    while (range + 1 < ranges.length && ranges[range + 1][0] <= pos) {
      range++;
    }
    return ranges[range]?.[2] ?? null;
  }
  let statement = 0;
  let initStart = 0;
  let entered = -1;
  function finish() {
    if (runtime[statement][1] === 0) {
      initializers.push(hash(content[0].view(initStart)) ^ 1n);
      initStart = content[0].length;
    }
  }
  while (offset < s.node_offset) {
    const d = owner();
    const size = uint();
    if (d === null || !size) {
      continue;
    }
    while (statement + 1 < runtime.length && runtime[statement + 1][0] <= pos) {
      finish();
      statement++;
    }
    if (entered !== d && ordered.has(d)) {
      const parent = content[runtime[statement][1]];
      parent.push(0xfa);
      const key = bytes(keys[d]);
      parent.append(key, 0, key.length);
    }
    entered = d;
    const target = content[d];
    target.append(data, pos, size);
    target.push(0xff);
  }
  while (statement < runtime.length) {
    finish();
    statement++;
  }
  // Identical tokens can parse differently after automatic semicolon insertion.
  pos = 0;
  range = -1;
  excluded = 0;
  while (offset < data.length) {
    const d = owner();
    const kind = data[offset++];
    if (d !== null) {
      content[d].push(0xfb);
      content[d].push(kind);
    }
  }
  if (offset !== data.length) {
    throw new Error("Invalid syntax frame");
  }
  return { content, initializers };
}

export function extract(s: Syntax, data: Buffer) {
  const scope = bind(s.scope, s.pure);
  const { spans, refs, used, targets, keys, children, gates, members } = scope;
  const { bindings, specs } = s;
  const owner = (pos: number) => spans.ranges[spans.index(pos)]?.[2] ?? null;
  const included = s.paths.map(([pos, name]) => {
    const d = owner(pos);
    if (d === null) {
      return false;
    }
    refs[d].push({ All: specs.length });
    specs.push(name);
    return true;
  });
  for (const [pos, name] of s.globals) {
    const d = owner(pos);
    if (d !== null) {
      refs[d].push({ Global: name });
    }
  }
  const imports = s.pending_imports.map(([spec, ids]) => [
    spec,
    ids.some((id) => used.has(id)),
  ]);
  const { global, order_pos, trace, pinned } = effects(s, scope);
  const uses = keys.map(() => new Set<bigint>());
  for (const [pos, name] of s.uses) {
    const d = owner(pos);
    if (d !== null) {
      uses[d].add(nameId(name));
    }
  }

  const { content, initializers } = syntaxBytes(s, data, spans, keys);
  function imported(index: number) {
    const { spec, imported } = bindings[index];
    const name =
      imported === "Default"
        ? "<default>"
        : imported === "Namespace"
          ? "<namespace>"
          : imported.Named;
    return [specs[spec], name];
  }
  const hashes = content.map((value, d) => {
    const tokens = value.view();
    const parts = [tokens];
    const ordered = refs[d].sort(compareRefs);
    refs[d] = ordered.filter(
      (r, i) => !i || compareRefs(ordered[i - 1], r) !== 0,
    );
    for (const r of refs[d]) {
      if (r.Import !== undefined) {
        const [spec, name] = imported(r.Import.binding);
        parts.push(bytes(spec), Buffer.of(0xfe), bytes(name), Buffer.of(0xfe));
      } else if (r.All !== undefined) {
        parts.push(bytes(specs[r.All]), Buffer.of(0xfd));
      } else if (r.Global !== undefined) {
        parts.push(bytes(r.Global), Buffer.of(0xfc));
      }
    }
    return hash(parts.length === 1 ? tokens : Buffer.concat(parts));
  });
  for (const [d, previous] of spans.enums) {
    hashes[d] = hash(
      Buffer.concat([
        littleEndian(hashes[d]),
        littleEndian(previous === null ? 0n : hashes[previous]),
      ]),
    );
  }
  const order: [bigint, number][] = [];
  let init = 0;
  for (const [, d] of spans.runtime) {
    if (!d) {
      order.push([initializers[init++], 0]);
    } else {
      const nodes = [d, ...children[d]].filter(
        (n) => order_pos[n] !== 0xffffffff,
      );
      nodes.sort((a, b) => order_pos[a] - order_pos[b] || a - b);
      for (const n of nodes) {
        order.push([hash(bytes(keys[n])), n]);
      }
    }
  }
  // Include the binding of each export, even if its target declaration did not change.
  const exports = new Map<string, bigint>();
  for (const [name, target] of targets) {
    let value: string;
    if (target.Local !== undefined) {
      value = "local:" + keys[target.Local];
    } else if (target.Binding !== undefined) {
      value = "import:" + imported(target.Binding).join("\0");
    } else if (target.ReExport !== undefined) {
      value =
        "reexport:" + specs[target.ReExport.spec] + "\0" + target.ReExport.name;
    } else {
      value = "namespace:" + specs[target.Namespace!];
    }
    const previous = exports.get(name);
    exports.set(
      name,
      hash(
        previous === undefined
          ? bytes(value)
          : Buffer.concat([littleEndian(previous), bytes(value)]),
      ),
    );
  }
  const star = s.stars.length
    ? hash(bytes(s.stars.map((i) => specs[i] + "\0").join("")))
    : null;
  const result = pinned.map((pin, d) => [
    [keys[d], [...members[d]].sort(([a], [b]) => compare(a, b)), children[d]],
    hashes[d],
    refs[d],
    gates[d],
    [...uses[d]].sort(byId),
    pin,
  ]);
  const segments = [...new Set(s.segments.map(nameId))].sort(byId);
  return {
    decls: result,
    order,
    imports,
    global,
    trace,
    targets,
    exports: [...exports],
    star,
    segments,
    included,
    ...heritage(s, scope),
  };
}

export async function serveFacts(
  scanModules: typeof import("./runner.ts").scanModules,
) {
  const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
  // Length-prefixed JSON metadata followed by the lexer and syntax-tree bytes.
  let buffer = Buffer.alloc(65536);
  let length = 0;
  for await (const chunk of Bun.stdin.stream()) {
    if (length + chunk.length > buffer.length) {
      const next = Buffer.allocUnsafe(
        Math.max(length + chunk.length, buffer.length * 2),
      );
      next.set(buffer.subarray(0, length));
      buffer = next;
    }
    buffer.set(chunk, length);
    length += chunk.length;
    if (length < 8 || length < buffer.readUInt32LE(0)) {
      continue;
    }
    const start = 8 + buffer.readUInt32LE(4);
    const input:
      | (Syntax & { modules?: never })
      | string[]
      | null
      | { modules: Parameters<typeof scanModules>[0]; policy: string } =
      JSON.parse(buffer.toString("utf8", 8, start));
    const payload = buffer.subarray(start, length);
    length = 0;
    if (input && !Array.isArray(input) && input.modules) {
      console.log(scanModules(input.modules, input.policy));
      continue;
    }
    const result =
      input === null
        ? hash(payload)
        : Array.isArray(input)
          ? input.map(nameId)
          : extract(input, payload);
    console.log(
      JSON.stringify(result, (_, v) =>
        typeof v === "bigint" ? rawJSON(v.toString()) : v,
      ),
    );
  }
}
