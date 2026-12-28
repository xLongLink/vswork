/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, writeFileSync } from "node:fs";
import type { Context, ESTree, ParsedProgram, Visitor } from "./parserTypes.ts";
import { extract, type Member, type Root, type Syntax } from "./facts.ts";
import type { ExportTarget, Origin } from "./graph.ts";
import { isModulePath, moduleReferences } from "./runnerPlugin.ts";

// These tags are part of Ripple's declaration hash format (OXC 0.155 AstType).
const kind = {
  name: 1,
  reference: 2,
  binding: 3,
  label: 4,
  this: 5,
  array: 6,
  object: 8,
  property: 9,
  template: 10,
  tagged: 11,
  quasi: 12,
  computed: 13,
  member: 14,
  privateField: 15,
  call: 16,
  new: 17,
  importMeta: 18,
  newTarget: 19,
  spread: 20,
  update: 21,
  unary: 22,
  binary: 23,
  privateIn: 24,
  logical: 25,
  conditional: 26,
  assign: 27,
  arrayTarget: 28,
  objectTarget: 29,
  targetRest: 30,
  targetDefault: 31,
  targetIdentifier: 32,
  targetProperty: 33,
  sequence: 34,
  super: 35,
  await: 36,
  chain: 37,
  group: 38,
  directive: 39,
  block: 41,
  variable: 42,
  declarator: 43,
  empty: 44,
  expression: 45,
  if: 46,
  doWhile: 47,
  while: 48,
  for: 49,
  forIn: 50,
  forOf: 51,
  continue: 52,
  break: 53,
  return: 54,
  switch: 56,
  case: 57,
  labeled: 58,
  throw: 59,
  try: 60,
  catch: 61,
  catchParameter: 62,
  debugger: 63,
  assignmentPattern: 64,
  objectPattern: 65,
  bindingProperty: 66,
  arrayPattern: 67,
  rest: 68,
  function: 69,
  parameters: 70,
  parameter: 71,
  restParameter: 72,
  body: 73,
  arrow: 74,
  yield: 75,
  class: 76,
  classBody: 77,
  method: 78,
  field: 79,
  privateName: 80,
  staticBlock: 81,
  importExpression: 83,
  exported: 90,
  default: 93,
  boolean: 97,
  null: 98,
  number: 99,
  string: 100,
  bigint: 101,
  regexp: 102,
  jsxElement: 103,
  jsxOpen: 104,
  jsxClose: 105,
  jsxFragment: 106,
  jsxFragmentOpen: 107,
  jsxFragmentClose: 108,
  jsxExpression: 111,
  jsxAttribute: 113,
  jsxSpread: 114,
  jsxIdentifier: 115,
  jsxText: 117,
  enum: 119,
  enumBody: 120,
  enumMember: 121,
  qualifiedName: 150,
  namespace: 167,
  moduleBlock: 169,
  importEquals: 182,
  externalModule: 183,
  decorator: 185,
  exportAssignment: 186,
};

type Policy = Pick<Syntax, "aliases" | "pure"> & {
  loaders: string[];
  globals: string[];
};
type TypeName =
  string | [qualifier: string, member: string] | { Local: string };

function typeName(
  node: ESTree.Node,
  parameters?: ESTree.TSTypeParameterDeclaration | null,
): TypeName | undefined {
  if (node.type === "Identifier") {
    return parameters?.params.some((param) => param.name.name === node.name)
      ? { Local: node.name }
      : node.name;
  }
  if (
    node.type === "MemberExpression" &&
    !node.computed &&
    node.object.type === "Identifier" &&
    node.property.type === "Identifier"
  ) {
    return [node.object.name, node.property.name];
  }
  if (node.type === "TSQualifiedName" && node.left.type === "Identifier") {
    return [node.left.name, node.right.name];
  }
}

function repositoryPath(value: string) {
  const size = Buffer.byteLength(value);
  return (
    size > 3 &&
    size < 240 &&
    value.includes("/") &&
    !/^[/. ]|[ /]$|\/\/|[\x00-\x1f*${}:?#|<>"\\]/.test(value)
  );
}

function enumLiteral(node: ESTree.Node): boolean {
  switch (node.type) {
    case "Literal":
      return (
        typeof node.value === "number" ||
        typeof node.value === "boolean" ||
        typeof node.value === "string"
      );
    case "TemplateLiteral":
      return node.expressions.length === 0;
    case "UnaryExpression":
      return enumLiteral(node.argument);
    case "BinaryExpression":
      return enumLiteral(node.left) && enumLiteral(node.right);
    default:
      return false;
  }
}

function analyze(
  source: Context["sourceCode"],
  program: ParsedProgram,
  { aliases, pure, loaders, globals }: Policy,
  restored?: Map<number, string>,
) {
  const namespaceBindings = new Set<number>();
  const refs = moduleReferences(source, namespaceBindings);
  if (!refs || source.hasBOM) {
    return;
  }
  const bytes = Buffer.from(source.text);
  const offsets = new Uint32Array(source.text.length + 1);
  let index = 0;
  for (let i = 0; i < bytes.length;) {
    offsets[index++] = i;
    const c = bytes[i];
    if (c >= 240) {
      index++;
    }
    i += c < 128 ? 1 : c < 224 ? 2 : c < 240 ? 3 : 4;
  }
  offsets[index] = bytes.length;

  const stream: number[] = [];
  let last = 0;
  function uint(n: number) {
    while (n >= 128) {
      stream.push((n & 127) | 128);
      n >>>= 7;
    }
    stream.push(n);
  }
  function position(node: { start: number }) {
    const pos = offsets[node.start];
    const delta = pos - last;
    uint((delta << 1) ^ (delta >> 31));
    last = pos;
  }
  function emit(node: { start: number }, tag: number) {
    position(node);
    stream.push(tag);
  }
  const opens: number[] = [];
  const pairs = new Map<number, number>();
  for (const token of program.tokens) {
    if (token.value === "(") {
      opens.push(token.start);
    } else if (token.value === ")" && opens.length) {
      pairs.set(opens.pop()!, token.start);
    }
    const start = offsets[token.start];
    position(token);
    const original = restored?.get(start);
    if (original) {
      if (
        token.value !==
        (original === "const" || original === "let"
          ? "var"
          : "$" + original.slice(1))
      ) {
        return;
      }
      bytes.write(original, start);
      uint(original.length);
    } else {
      uint(offsets[token.end] - start);
    }
  }
  last = 0;
  const s: Syntax = {
    scope: { statements: [], symbols: [], receivers: [], local_exports: [] },
    globals: [],
    paths: [],
    aliases,
    types: [],
    classes: [],
    segments: [],
    uses: [],
    pure,
    specs: [],
    bindings: [],
    pending_imports: [],
    stars: [],
    contexts: [],
    variables: [],
    false_consts: [],
    operations: [],
    debug: process.env.RIPPLE_EFFECT_DEBUG !== undefined,
    excluded: [],
    source_size: bytes.length,
    node_offset: bytes.length + stream.length,
  };
  const loads: number[] = [];
  const paths: Syntax["paths"] = [];
  const roots: Syntax["paths"] = [];
  const folders: [number, string, boolean, [string, string]][] = [];
  function pathLiteral(start: number, value: string) {
    if (isModulePath(value, aliases)) {
      paths.push([start, value]);
    } else if (repositoryPath(value)) {
      roots.push([start, value]);
    }
  }
  const specs: [string, boolean][] = [];
  const origins = new Map<string, Origin>();
  const localTypes: [name: string, bases: TypeName[], exported: boolean][] = [];
  const classes: [
    index: number,
    interfaces: TypeName[],
    parent: ESTree.Expression | null,
  ][] = [];
  const namespaceImports = new Map<string, number>();
  const locals = new Set<string>();
  const reexports: Syntax["types"] = [];
  const resolved = new Map<number, number>();
  for (const [id, uses] of refs) {
    for (const ref of uses) {
      resolved.set(ref.identifier.start, id);
    }
  }
  let context = 0;
  let parentheses = 0;
  let tests = 0;
  const nested = new Map<number, number>();
  const redeclarations = new Map<number, number>();
  for (const scope of source.scopeManager.scopes) {
    for (const variable of scope.variables) {
      const id = variable.identifiers[0];
      if (!id) {
        continue;
      }
      if (refs.has(id.start)) {
        for (let i = 1; i < variable.identifiers.length; i++) {
          redeclarations.set(variable.identifiers[i].start, id.start);
        }
      } else {
        for (const ref of variable.references) {
          nested.set(ref.identifier.start, id.start);
        }
      }
    }
  }
  function segment(text: string) {
    for (const part of text.split(/[/\\]/)) {
      if (/^[a-zA-Z0-9_@.-]{1,100}$/.test(part)) {
        s.segments.push(part);
      }
    }
  }
  const declarations = new Map<number, number[]>();
  function symbol(
    id: ESTree.BindingIdentifier,
    binding: number | null,
    variable?: ESTree.VariableDeclaration["kind"],
  ) {
    const key = redeclarations.get(id.start) ?? id.start;
    const scoped = namespaceBindings.has(key);
    const uses = refs!.get(key);
    const positions = declarations.get(key);
    if (positions) {
      positions.push(offsets[id.start]);
      return true;
    }
    if (!uses) {
      return false;
    }
    if (!scoped) {
      locals.add(id.name);
    }
    const parent = id.parent;
    s.variables.push([
      key,
      !!variable,
      !!variable && variable !== "const",
      parent?.type === "FunctionDeclaration" ||
        (parent?.type === "VariableDeclarator" &&
          (parent.init?.type === "ArrowFunctionExpression" ||
            parent.init?.type === "FunctionExpression")),
    ]);
    const starts =
      key === id.start ? [offsets[key]] : [offsets[key], offsets[id.start]];
    declarations.set(key, starts);
    s.scope.symbols.push([
      key,
      scoped ? null : id.name,
      binding,
      starts,
      uses.map(({ identifier }) => {
        const parent = identifier.parent;
        return [
          offsets[identifier.start],
          parent?.type === "MemberExpression" &&
          parent.object === identifier &&
          !grouped(identifier)
            ? property(parent)
            : null,
        ];
      }),
    ]);
    return true;
  }
  function typeSegments(node: ESTree.Node) {
    if (node.type === "Literal" && typeof node.value === "string") {
      segment(node.value);
    } else if (node.type === "TemplateLiteral") {
      for (const part of node.quasis) {
        segment(part.value.cooked ?? part.value.raw);
      }
    }
    for (const key of source.visitorKeys[node.type]) {
      const child = Reflect.get(node, key);
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item) {
            typeSegments(item);
          }
        }
      } else if (child) {
        typeSegments(child);
      }
    }
  }
  function typeSyntax(node: ESTree.Node) {
    let literals = false;
    for (const token of source.getTokens(node)) {
      if (token.value === "(") {
        parentheses++;
      }
      literals ||= token.type === "Template" || token.type === "String";
    }
    if (literals) {
      typeSegments(node);
    }
  }
  function annotation(node?: ESTree.Node | null) {
    if (node) {
      s.excluded.push([offsets[node.start], offsets[node.end]]);
      typeSyntax(node);
    }
  }
  function pattern(
    node:
      | ESTree.BindingPattern
      | ESTree.BindingRestElement
      | ESTree.FormalParameterRest,
    binding?: { names: string[]; kind: ESTree.VariableDeclaration["kind"] },
  ): boolean {
    annotation(node.typeAnnotation);
    switch (node.type) {
      case "Identifier":
        emit(node, kind.binding);
        binding?.names.push(node.name);
        return (
          node.name !== "this" && (!binding || symbol(node, null, binding.kind))
        );
      case "AssignmentPattern":
        if (node.start !== node.left.start) {
          return false;
        }
        emit(node, kind.assignmentPattern);
        return pattern(node.left, binding) && expression(node.right);
      case "RestElement":
        // Lint can accept or reorder malformed rest bindings that the
        // native parser recovers differently. Require a final binding.
        if (
          (node.argument.type !== "Identifier" &&
            node.argument.type !== "ArrayPattern") ||
          node.optional ||
          source.getTokenBefore(node.argument)?.start !== node.start
        ) {
          return false;
        }
        if (
          node.parent?.type === "ObjectPattern" ||
          node.parent?.type === "ArrayPattern"
        ) {
          const close = node.parent?.type === "ObjectPattern" ? "}" : "]";
          if (
            node.typeAnnotation ||
            source.getTokenAfter(node.argument)?.value !== close
          ) {
            return false;
          }
        } else if (source.getTokenAfter(node)?.value !== ")") {
          return false;
        }
        emit(node, kind.rest);
        return pattern(node.argument, binding);
      case "ArrayPattern":
        emit(node, kind.arrayPattern);
        return node.elements.every((item) => !item || pattern(item, binding));
      case "ObjectPattern":
        emit(node, kind.objectPattern);
        for (const item of node.properties) {
          if (item.type === "RestElement") {
            return pattern(item, binding);
          }
          emit(item, kind.bindingProperty);
          if (item.computed) {
            if (!expression(item.key)) {
              return false;
            }
          } else if (item.key.type === "Identifier") {
            emit(item.key, kind.name);
            s.uses.push([offsets[item.start], item.key.name]);
          } else if (
            item.key.type === "Literal" &&
            typeof item.key.value === "string" &&
            expression(item.key)
          ) {
            s.uses.push([offsets[item.start], item.key.value]);
          } else {
            return false;
          }
          if (!pattern(item.value, binding)) {
            return false;
          }
        }
        return true;
    }
  }
  function variables(
    node: ESTree.VariableDeclaration,
    names?: string[],
    members?: Member[],
  ) {
    let declaration = node.kind;
    const original = restored?.get(offsets[node.start]);
    if (original) {
      if (
        !names ||
        node.kind !== "var" ||
        node.declarations[0]?.id.type !== "Identifier" ||
        (original !== "const" && original !== "let")
      ) {
        return false;
      }
      restored!.delete(offsets[node.start]);
      declaration = original;
    }
    if (node.declare) {
      return false;
    }
    emit(node, kind.variable);
    for (const decl of node.declarations) {
      emit(decl, kind.declarator);
      if (!pattern(decl.id, names && { names, kind: declaration })) {
        return false;
      }
      if (!decl.init) {
        continue;
      }
      const id = decl.id;
      const simple = declaration === "const" && id.type === "Identifier";
      if (
        names &&
        simple &&
        node.parent?.type === "Program" &&
        decl.init.type === "Literal" &&
        decl.init.value === false &&
        !grouped(decl.init)
      ) {
        s.false_consts.push(id.name);
      }
      if (
        !expression(
          decl.init,
          simple && node.declarations.length === 1 ? members : undefined,
        )
      ) {
        return false;
      }
    }
    return true;
  }
  function enumBody(
    node: ESTree.TSEnumDeclaration,
    members?: Member[],
  ): boolean {
    if (node.declare) {
      return false;
    }
    emit(node, kind.enum);
    emit(node.id, kind.binding);
    emit(node.body, kind.enumBody);
    for (const item of node.body.members) {
      if (item.computed) {
        return false;
      }
      emit(item, kind.enumMember);
      let name: string;
      if (item.id.type === "Identifier") {
        emit(item.id, kind.name);
        name = item.id.name;
      } else if (
        item.id.type === "Literal" &&
        typeof item.id.value === "string" &&
        expression(item.id)
      ) {
        name = item.id.value;
      } else {
        return false;
      }
      if (item.initializer && !expression(item.initializer)) {
        return false;
      }
      members?.push([
        offsets[item.start],
        offsets[item.end],
        name,
        !item.initializer
          ? "ImplicitEnum"
          : enumLiteral(item.initializer)
            ? "Enum"
            : "DynamicEnum",
      ]);
    }
    return true;
  }
  function namespaceBody(
    node: ESTree.TSModuleDeclaration,
    members?: Member[],
  ): boolean {
    if (!node.body || node.declare || node.id.type !== "Identifier") {
      return false;
    }
    emit(node, kind.namespace);
    emit(node.id, kind.binding);
    emit(node.body, kind.moduleBlock);
    for (const item of node.body.body) {
      const exposed = item.type === "ExportNamedDeclaration";
      const decl = exposed ? item.declaration : item;
      if (!decl) {
        return false;
      }
      if (exposed) {
        emit(item, kind.exported);
      }
      const names: string[] = [];
      if (members && decl.type === "VariableDeclaration") {
        if (!variables(decl, names)) {
          return false;
        }
      } else {
        if (
          members &&
          (decl.type === "FunctionDeclaration" ||
            decl.type === "ClassDeclaration" ||
            decl.type === "TSModuleDeclaration" ||
            decl.type === "TSEnumDeclaration")
        ) {
          if (
            !decl.id ||
            decl.id.type !== "Identifier" ||
            !symbol(decl.id, null)
          ) {
            return false;
          }
          names.push(decl.id.name);
        }
        if (!execute(decl)) {
          return false;
        }
      }
      if (exposed && names.length === 1) {
        members?.push([
          offsets[item.start],
          offsets[item.end],
          names[0],
          "Namespace",
        ]);
      }
    }
    return true;
  }
  function execute(stmt: ESTree.Node): boolean {
    switch (stmt.type) {
      case "EmptyStatement":
        emit(stmt, kind.empty);
        return true;
      case "BlockStatement":
        emit(stmt, kind.block);
        return stmt.body.every(execute);
      case "DebuggerStatement":
        emit(stmt, kind.debugger);
        return true;
      case "FunctionDeclaration":
        return functionBody(stmt);
      case "ClassDeclaration":
        return classBody(stmt);
      case "TSModuleDeclaration":
        return !stmt.global && namespaceBody(stmt);
      case "TSEnumDeclaration":
        return enumBody(stmt);
      case "TSDeclareFunction":
      case "TSInterfaceDeclaration":
      case "TSTypeAliasDeclaration":
        annotation(stmt);
        return true;
      case "TryStatement": {
        emit(stmt, kind.try);
        if (!execute(stmt.block)) {
          return false;
        }
        const handler = stmt.handler;
        if (handler) {
          emit(handler, kind.catch);
          if (handler.param) {
            parentheses++;
            emit(handler.param, kind.catchParameter);
            if (!pattern(handler.param)) {
              return false;
            }
          }
          if (!execute(handler.body)) {
            return false;
          }
        }
        return !stmt.finalizer || execute(stmt.finalizer);
      }
      case "SwitchStatement":
        emit(stmt, kind.switch);
        parentheses++;
        return (
          expression(stmt.discriminant) &&
          stmt.cases.every((branch) => {
            emit(branch, kind.case);
            return (
              (!branch.test || expression(branch.test)) &&
              branch.consequent.every(execute)
            );
          })
        );
      case "DoWhileStatement":
        emit(stmt, kind.doWhile);
        parentheses++;
        return execute(stmt.body) && expression(stmt.test);
      case "IfStatement":
      case "WhileStatement": {
        emit(stmt, stmt.type === "IfStatement" ? kind.if : kind.while);
        parentheses++;
        if (!expression(stmt.test)) {
          return false;
        }
        if (stmt.type === "WhileStatement") {
          return execute(stmt.body);
        }
        const outer = context;
        if (stmt.test.type === "Identifier" && !grouped(stmt.test)) {
          context = s.contexts.push([outer, { Guard: stmt.test.name }]);
        }
        const ok = execute(stmt.consequent);
        context = outer;
        return ok && (!stmt.alternate || execute(stmt.alternate));
      }
      case "ExpressionStatement":
        emit(stmt, stmt.directive ? kind.directive : kind.expression);
        return expression(stmt.expression);
      case "ReturnStatement":
      case "ThrowStatement":
        emit(stmt, stmt.type === "ReturnStatement" ? kind.return : kind.throw);
        return !stmt.argument || expression(stmt.argument);
      case "VariableDeclaration":
        return variables(stmt);
      case "ForOfStatement":
      case "ForInStatement":
        emit(stmt, stmt.type === "ForOfStatement" ? kind.forOf : kind.forIn);
        parentheses++;
        return (
          (stmt.left.type === "VariableDeclaration"
            ? variables(stmt.left)
            : expression(stmt.left)) &&
          expression(stmt.right) &&
          execute(stmt.body)
        );
      case "ForStatement":
        emit(stmt, kind.for);
        parentheses++;
        return (
          (!stmt.init ||
            (stmt.init.type === "VariableDeclaration"
              ? variables(stmt.init)
              : expression(stmt.init))) &&
          (!stmt.test || expression(stmt.test)) &&
          (!stmt.update || expression(stmt.update)) &&
          execute(stmt.body)
        );
      case "LabeledStatement":
        emit(stmt, kind.labeled);
        emit(stmt.label, kind.label);
        return execute(stmt.body);
      case "BreakStatement":
      case "ContinueStatement":
        emit(stmt, stmt.type === "BreakStatement" ? kind.break : kind.continue);
        if (stmt.label) {
          emit(stmt.label, kind.label);
        }
        return true;
      default:
        return false;
    }
  }
  function classBody(node: ESTree.Class, members?: Member[]): boolean {
    if (node.declare) {
      return false;
    }
    annotation(node.typeParameters);
    annotation(node.superTypeArguments);
    emit(node, kind.class);
    if (!decorators(node.decorators, true)) {
      return false;
    }
    if (node.id) {
      emit(node.id, kind.binding);
    }
    const parent = node.superClass;
    if (parent) {
      s.operations.push([
        offsets[node.start],
        offsets[node.end],
        context,
        { kind: "Extends", base: root(parent) },
      ]);
      if (!expression(parent)) {
        return false;
      }
    }
    const interfaces: TypeName[] = [];
    for (const item of node.implements ?? []) {
      annotation(item);
      const name = typeName(item.expression, node.typeParameters);
      if (name) {
        interfaces.push(name);
      }
    }
    if (members) {
      if (parent || interfaces.length) {
        classes.push([s.scope.statements.length, interfaces, parent]);
      }
      if (node.id && node.parent?.type !== "ExportDefaultDeclaration") {
        const base = parent && inner(parent);
        localTypes.push([
          node.id.name,
          base?.type === "Identifier" ? [...interfaces, base.name] : interfaces,
          false,
        ]);
      }
    }
    emit(node.body, kind.classBody);
    for (const item of node.body.body) {
      if (item.type === "StaticBlock") {
        emit(item, kind.staticBlock);
        s.operations.push([
          offsets[item.start],
          offsets[item.end],
          context,
          { kind: "StaticBlock" },
        ]);
        if (!item.body.every(execute)) {
          return false;
        }
        continue;
      }
      if (
        item.type === "TSIndexSignature" ||
        item.type === "TSAbstractMethodDefinition" ||
        item.type === "TSAbstractPropertyDefinition" ||
        (item.type === "MethodDefinition" && !item.value.body) ||
        (item.type === "PropertyDefinition" && item.declare)
      ) {
        annotation(item);
        continue;
      }
      if (
        item.type !== "MethodDefinition" &&
        item.type !== "PropertyDefinition"
      ) {
        return false;
      }
      emit(item, item.type === "MethodDefinition" ? kind.method : kind.field);
      if (!decorators(item.decorators)) {
        return false;
      }
      if (item.computed) {
        if (!expression(item.key)) {
          return false;
        }
      } else if (item.key.type === "Identifier") {
        emit(item.key, kind.name);
      } else if (item.key.type === "PrivateIdentifier") {
        emit(item.key, kind.privateName);
      } else {
        return false;
      }
      if (item.type === "MethodDefinition") {
        if (!functionBody(item.value)) {
          return false;
        }
        if (
          item.kind !== "constructor" &&
          !item.computed &&
          item.key.type === "Identifier"
        ) {
          members?.push([
            offsets[item.start],
            offsets[item.end],
            item.key.name,
            item.static ? "Static" : "Instance",
          ]);
        }
      } else if (item.type === "PropertyDefinition") {
        annotation(item.typeAnnotation);
        const outer = context;
        if (!item.static) {
          context = s.contexts.push([outer, "Field"]);
        } else if (!item.computed && item.key.type === "Identifier") {
          members?.push([
            offsets[item.start],
            offsets[item.end],
            item.key.name,
            "StaticField",
          ]);
        }
        if (item.value && !expression(item.value)) {
          return false;
        }
        context = outer;
      }
    }
    return true;
  }
  function decorators(items: ESTree.Decorator[] | undefined, onClass = false) {
    if (!items?.length) {
      return true;
    }
    const outer = context;
    if (!onClass) {
      context = s.contexts.push([outer, "Decorator"]);
    }
    for (const item of items) {
      emit(item, kind.decorator);
      s.operations.push([
        offsets[item.start],
        offsets[item.end],
        context,
        { kind: "Decorator" },
      ]);
      if (!expression(item.expression)) {
        return false;
      }
    }
    context = outer;
    return true;
  }
  function functionBody(
    fn: ESTree.Function | ESTree.ArrowFunctionExpression,
  ): boolean {
    if (!fn.body || (fn.type !== "ArrowFunctionExpression" && fn.declare)) {
      return false;
    }
    annotation(fn.typeParameters);
    annotation(fn.returnType);
    emit(
      fn,
      fn.type === "ArrowFunctionExpression" ? kind.arrow : kind.function,
    );
    if (fn.id) {
      emit(fn.id, kind.binding);
    }
    const open = source.getFirstToken(fn, {
      filter: (t) =>
        t.value === "(" && t.start >= (fn.typeParameters?.end ?? fn.start),
    });
    if (open && open.start < (fn.params[0] ?? fn.body).start) {
      parentheses++;
      emit(open, kind.parameters);
    } else if (
      fn.type === "ArrowFunctionExpression" &&
      fn.params.length === 1
    ) {
      emit(fn.params[0], kind.parameters);
    } else {
      return false;
    }
    const outer = context;
    const parent = fn.parent;
    const immediate = parent?.type === "CallExpression" && parent.callee === fn;
    const argument =
      (parent?.type === "CallExpression" || parent?.type === "NewExpression") &&
      !grouped(fn);
    context = s.contexts.push([outer, { Function: [immediate, argument] }]);
    for (const item of fn.params) {
      if (
        item.type === "Identifier" &&
        item.name === "this" &&
        item === fn.params[0]
      ) {
        annotation(item);
        continue;
      }
      const param = item.type === "TSParameterProperty" ? item.parameter : item;
      emit(
        item.decorators?.[0] ?? item,
        param.type === "RestElement" ? kind.restParameter : kind.parameter,
      );
      if (!decorators(item.decorators)) {
        return false;
      }
      // A parameter initializer belongs to the parameter, not an assignment pattern.
      if (
        param.type === "AssignmentPattern"
          ? param.start !== param.left.start ||
            !pattern(param.left) ||
            !expression(param.right)
          : !pattern(param)
      ) {
        return false;
      }
    }
    let ok: boolean;
    if (fn.body.type === "BlockStatement") {
      emit(fn.body, kind.body);
      ok = fn.body.body.every(execute);
    } else {
      ok = expression(fn.body);
    }
    context = outer;
    return ok;
  }
  function property(node: ESTree.MemberExpression) {
    if (!node.computed && node.property.type === "Identifier") {
      return node.property.name;
    }
    return node.computed &&
      node.property.type === "Literal" &&
      typeof node.property.value === "string"
      ? node.property.value
      : null;
  }
  function inner(node: ESTree.Node): ESTree.Node {
    while (
      node.type === "TSAsExpression" ||
      node.type === "TSSatisfiesExpression" ||
      node.type === "TSInstantiationExpression" ||
      node.type === "TSNonNullExpression" ||
      node.type === "TSTypeAssertion"
    ) {
      node = node.expression;
    }
    return node;
  }
  function root(
    node: ESTree.Node,
    member: string | null = null,
    indirect = false,
  ): Root {
    if (node.type === "Identifier") {
      const id = resolved.get(node.start) ?? nested.get(node.start);
      return [
        id === undefined ? { Global: node.name } : { Symbol: id },
        member,
        !grouped(node),
        indirect,
      ];
    }
    if (
      node.type === "MemberExpression" ||
      node.type === "CallExpression" ||
      node.type === "TSAsExpression" ||
      node.type === "TSSatisfiesExpression" ||
      node.type === "TSNonNullExpression"
    ) {
      const base =
        node.type === "MemberExpression"
          ? root(
              node.object,
              property(node),
              indirect || node.property.type === "PrivateIdentifier",
            )
          : node.type === "CallExpression"
            ? root(node.callee, null, true)
            : root(node.expression, member, indirect);
      base[2] = false;
      return base;
    }
    const value =
      node.type === "ArrowFunctionExpression" ||
      node.type === "FunctionExpression" ||
      node.type === "TemplateLiteral" ||
      node.type === "ThisExpression" ||
      node.type === "NewExpression" ||
      node.type === "ObjectExpression" ||
      node.type === "ArrayExpression" ||
      (node.type === "Literal" &&
        (typeof node.value === "string" ||
          typeof node.value === "number" ||
          Object.hasOwn(node, "regex")));
    return [value ? "Value" : "Unknown", member, false, indirect];
  }
  // Lint omits grouping nodes. Exclude the delimiters of calls and conditions.
  function groupAt(node: ESTree.Node, depth: number) {
    if (node.parent?.type === "ChainExpression") {
      return;
    }
    const before = source.getTokenBefore(node, depth);
    if (
      before?.value !== "(" ||
      pairs.get(before.start) !== source.getTokenAfter(node, depth)?.start
    ) {
      return;
    }
    const p = node.parent!;
    if (!p) {
      return;
    }
    if (
      (p.type === "ImportExpression" ||
        p.type === "TSExternalModuleReference" ||
        ((p.type === "CallExpression" || p.type === "NewExpression") &&
          p.callee !== node)) &&
      pairs.get(before.start) === source.getLastToken(p)?.start
    ) {
      return;
    }
    if (
      p.type === "DoWhileStatement" &&
      p.test === node &&
      source.getTokenBefore(before)?.value === "while"
    ) {
      return;
    }
    if (
      (p.type === "IfStatement" ||
        p.type === "WhileStatement" ||
        p.type === "SwitchStatement") &&
      source.getFirstToken(p, 1)?.start === before.start
    ) {
      return;
    }
    return before;
  }
  function grouped(node: ESTree.Node) {
    let group = groupAt(node, 0);
    if (!group) {
      return;
    }
    let depth = 0;
    for (
      let outer = groupAt(node, 1);
      outer;
      outer = groupAt(node, depth + 1)
    ) {
      group = outer;
      depth++;
    }
    return { start: group.start, depth };
  }
  function jsxName(node: ESTree.JSXElementName) {
    if (node.type !== "JSXIdentifier" || node.name === "this") {
      return false;
    }
    const component = !/^[a-z]/.test(node.name) && !node.name.includes("-");
    emit(node, component ? kind.reference : kind.jsxIdentifier);
    const symbol = resolved.get(node.start);
    if (component && symbol !== undefined) {
      s.operations.push([
        offsets[node.start],
        offsets[node.end],
        context,
        { kind: "Read", symbol, value: true, argument: false },
      ]);
    }
    return true;
  }
  function expression(node: ESTree.Node, members?: Member[]): boolean {
    const group = grouped(node);
    if (group) {
      parentheses += group.depth + 1;
      // OXC unwraps parentheses when converting an expression to an assignment target.
      const parent = node.parent;
      if (
        !(parent?.type === "AssignmentExpression" && parent.left === node) &&
        parent?.type !== "UpdateExpression"
      ) {
        emit(group, kind.group);
        for (let depth = group.depth - 1; depth >= 0; depth--) {
          emit(source.getTokenBefore(node, depth)!, kind.group);
        }
      }
    }
    const start = offsets[node.start];
    const end = offsets[node.end];
    switch (node.type) {
      case "ClassExpression":
        return classBody(node);
      case "JSXElement": {
        const { openingElement: open, closingElement: close } = node;
        emit(node, kind.jsxElement);
        emit(open, kind.jsxOpen);
        annotation(open.typeArguments);
        if (!jsxName(open.name)) {
          return false;
        }
        for (const attr of open.attributes) {
          if (attr.type === "JSXSpreadAttribute") {
            emit(attr, kind.jsxSpread);
            if (!expression(attr.argument)) {
              return false;
            }
          } else {
            if (attr.name.type !== "JSXIdentifier") {
              return false;
            }
            emit(attr, kind.jsxAttribute);
            emit(attr.name, kind.jsxIdentifier);
            if (attr.value && !expression(attr.value)) {
              return false;
            }
          }
        }
        if (!node.children.every((child) => expression(child))) {
          return false;
        }
        if (close) {
          emit(close, kind.jsxClose);
          return jsxName(close.name);
        }
        return true;
      }
      case "JSXFragment":
        emit(node, kind.jsxFragment);
        emit(node.openingFragment, kind.jsxFragmentOpen);
        if (!node.children.every((child) => expression(child))) {
          return false;
        }
        emit(node.closingFragment, kind.jsxFragmentClose);
        return true;
      case "JSXText":
        emit(node, kind.jsxText);
        return true;
      case "JSXExpressionContainer":
        emit(node, kind.jsxExpression);
        return expression(node.expression);
      case "SpreadElement":
        emit(node, kind.spread);
        return expression(node.argument);
      case "ArrowFunctionExpression":
      case "FunctionExpression":
        return functionBody(node);
      case "ChainExpression":
        emit(node, kind.chain);
        return expression(node.expression);
      case "YieldExpression":
        emit(node, kind.yield);
        return !node.argument || expression(node.argument);
      case "TaggedTemplateExpression":
        emit(node, kind.tagged);
        s.operations.push([
          start,
          end,
          context,
          { kind: "Tag", tag: root(node.tag) },
        ]);
        annotation(node.typeArguments);
        return expression(node.tag) && expression(node.quasi);
      case "TemplateLiteral": {
        emit(node, kind.template);
        for (const quasi of node.quasis) {
          emit({ start: quasi.start + 1 }, kind.quasi);
          const part = quasi.value.cooked ?? quasi.value.raw;
          if (!part.isWellFormed()) {
            return false;
          }
          segment(part);
        }
        const prefix = node.quasis[0].value.cooked;
        const suffix = node.quasis.at(-1)!.value.cooked;
        if (prefix !== null && suffix !== null) {
          if (!node.expressions.length) {
            if (node.parent?.type !== "ImportExpression" || group) {
              pathLiteral(start, prefix);
            }
          } else if (prefix.includes("/")) {
            const slash = prefix.lastIndexOf("/");
            const folder = prefix.slice(0, slash);
            const relative =
              folder === "." ||
              folder === ".." ||
              folder.startsWith("./") ||
              folder.startsWith("../");
            const alias = aliases.some((key) => (folder + "/").startsWith(key));
            if (relative || alias || repositoryPath(folder)) {
              folders.push([
                start,
                folder,
                !relative && !alias,
                [prefix.slice(slash + 1), suffix],
              ]);
            }
          }
        }
        return node.expressions.every((part) => expression(part));
      }
      case "Super":
        emit(node, kind.super);
        s.scope.receivers.push([start, null]);
        return true;
      case "MetaProperty":
        emit(
          node,
          node.meta.name === "import" ? kind.importMeta : kind.newTarget,
        );
        return true;
      case "ImportExpression":
        emit(node, kind.importExpression);
        parentheses++;
        if (
          node.source.type === "Literal" &&
          typeof node.source.value === "string" &&
          !grouped(node.source)
        ) {
          s.paths.push([start, node.source.value]);
        }
        s.operations.push([start, end, context, { kind: "Import" }]);
        return (
          expression(node.source) && (!node.options || expression(node.options))
        );
      case "SequenceExpression":
        emit(node, kind.sequence);
        return node.expressions.every((part) => expression(part));
      case "ArrayPattern":
        emit(node, kind.arrayTarget);
        return node.elements.every(
          (element) => !element || expression(element),
        );
      case "ObjectPattern":
        emit(node, kind.objectTarget);
        for (const item of node.properties) {
          if (item.type === "RestElement") {
            if (!expression(item)) {
              return false;
            }
            continue;
          }
          if (item.computed || item.key.type !== "Identifier") {
            return false;
          }
          s.uses.push([offsets[item.start], item.key.name]);
          emit(
            item,
            item.shorthand ? kind.targetIdentifier : kind.targetProperty,
          );
          if (!item.shorthand) {
            emit(item.key, kind.name);
          }
          if (!expression(item.value)) {
            return false;
          }
        }
        return true;
      case "AssignmentPattern":
        if (node.parent?.type !== "Property" || !node.parent.shorthand) {
          emit(node, kind.targetDefault);
        }
        return expression(node.left) && expression(node.right);
      case "RestElement":
        emit(node, kind.targetRest);
        return expression(node.argument);
      case "UpdateExpression":
      case "AssignmentExpression": {
        const target =
          node.type === "AssignmentExpression" ? node.left : node.argument;
        if (target.type === "Identifier") {
          const symbol =
            resolved.get(target.start) ?? nested.get(target.start) ?? null;
          s.operations.push([start, end, context, { kind: "Assign", symbol }]);
        } else if (target.type === "MemberExpression") {
          if (target.property.type === "PrivateIdentifier") {
            s.operations.push([
              start,
              end,
              context,
              node.type === "UpdateExpression"
                ? { kind: "OtherWrite" }
                : { kind: "Private", object: root(target.object) },
            ]);
          } else {
            s.operations.push([
              start,
              end,
              context,
              { kind: "Write", object: root(target.object, property(target)) },
            ]);
          }
        } else {
          s.operations.push([start, end, context, { kind: "OtherWrite" }]);
        }
        emit(
          node,
          node.type === "AssignmentExpression" ? kind.assign : kind.update,
        );
        return (
          expression(target) &&
          (node.type === "UpdateExpression" || expression(node.right))
        );
      }
      case "ThisExpression":
        emit(node, kind.this);
        s.scope.receivers.push([
          start,
          !group &&
          node.parent?.type === "MemberExpression" &&
          !node.parent.computed &&
          node.parent.property.type === "Identifier"
            ? node.parent.property.name
            : null,
        ]);
        return true;
      case "UnaryExpression":
      case "AwaitExpression":
        if (node.type === "AwaitExpression") {
          s.operations.push([start, end, context, { kind: "Await" }]);
        } else if (node.operator === "delete") {
          const arg = node.argument;
          s.operations.push([
            start,
            end,
            context,
            {
              kind: "Delete",
              object:
                arg.type === "MemberExpression" && !grouped(arg)
                  ? root(arg)
                  : null,
            },
          ]);
        }
        emit(node, node.type === "AwaitExpression" ? kind.await : kind.unary);
        return expression(node.argument);
      case "BinaryExpression":
      case "LogicalExpression":
        if (node.left.type === "PrivateIdentifier") {
          emit(node, kind.privateIn);
          emit(node.left, kind.privateName);
          return expression(node.right);
        }
        emit(
          node,
          node.type === "BinaryExpression" ? kind.binary : kind.logical,
        );
        return expression(node.left) && expression(node.right);
      case "ConditionalExpression":
        emit(node, kind.conditional);
        return (
          expression(node.test) &&
          expression(node.consequent) &&
          expression(node.alternate)
        );
      case "CallExpression":
      case "NewExpression": {
        const callee = node.callee;
        annotation(node.typeArguments);
        const args = node.arguments.map((arg) =>
          arg.type === "SpreadElement" ? null : root(arg),
        );
        const target = root(callee);
        let wrapped: Member[] | undefined;
        if (node.type === "NewExpression") {
          const last = source.getLastToken(node);
          emit(node, kind.new);
          s.operations.push([
            start,
            end,
            context,
            { kind: "New", callee: target, arguments: args },
          ]);
          if (
            !args.length &&
            (last?.value !== ")" ||
              last.start < callee.end ||
              source.getTokenBefore(last)?.value !== "(")
          ) {
            return expression(callee);
          }
        } else {
          const call = inner(callee);
          const access =
            call.type === "MemberExpression" &&
            !call.computed &&
            call.property.type === "Identifier"
              ? call
              : null;
          const direct = call.type === "Identifier" ? call.name : null;
          const key = access && access.property.name;
          if (direct === "test" || direct === "it") {
            tests++;
          } else if (
            direct === "require" ||
            loaders.includes(key ?? direct ?? "")
          ) {
            const arg = node.arguments[0];
            if (
              arg?.type === "Literal" &&
              typeof arg.value === "string" &&
              !grouped(arg)
            ) {
              s.paths.push([start, arg.value]);
            }
          }
          const raw = call === callee && !grouped(callee);
          const object = raw && access ? access.object : null;
          const method = raw ? key : null;
          const name =
            object?.type === "Identifier" && !grouped(object)
              ? object.name
              : raw
                ? direct
                : null;
          const base = access && inner(access.object);
          const symbol =
            base?.type === "Identifier"
              ? (resolved.get(base.start) ?? nested.get(base.start))
              : undefined;
          const receiver =
            base?.type === "ThisExpression"
              ? "This"
              : symbol === undefined
                ? null
                : { Symbol: symbol };
          const first = node.arguments[0];
          const value = first && inner(first);
          if (
            members &&
            name &&
            args.length === 1 &&
            first.type === "ObjectExpression" &&
            !grouped(first)
          ) {
            members.push([start, end, name, { Wrapper: method }]);
            wrapped = members;
          }
          emit(node, kind.call);
          s.operations.push([
            start,
            end,
            context,
            {
              kind: "Call",
              callee: target,
              arguments: args,
              name,
              method,
              receiver: object && root(object),
              member: key && receiver ? [receiver, key] : null,
              literal:
                value?.type === "ObjectExpression" ||
                value?.type === "ArrayExpression",
            },
          ]);
        }
        parentheses++;
        return (
          expression(callee) &&
          node.arguments.every((a) => expression(a, wrapped))
        );
      }
      case "TSInstantiationExpression":
        annotation(node.typeArguments);
        return expression(node.expression);
      case "TSTypeAssertion":
        typeSyntax(node.typeAnnotation);
        s.excluded.push([
          start,
          offsets[(grouped(node.expression) ?? node.expression).start],
        ]);
        return expression(node.expression);
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSNonNullExpression": {
        if (node.type !== "TSNonNullExpression") {
          typeSyntax(node.typeAnnotation);
        }
        if (
          !expression(
            node.expression,
            node.type === "TSNonNullExpression" ? undefined : members,
          )
        ) {
          return false;
        }
        if (
          node.type !== "TSNonNullExpression" &&
          node.typeAnnotation.end < node.end
        ) {
          for (const token of source.getTokensBetween(
            node.expression,
            node.typeAnnotation,
          )) {
            if (token.value === "(") {
              parentheses++;
            }
          }
        }
        const group = grouped(node.expression);
        const valueEnd = group
          ? pairs.get(group.start)! + 1
          : node.expression.end;
        s.excluded.push([offsets[valueEnd], end]);
        return true;
      }
      case "Identifier": {
        emit(node, kind.reference);
        const symbol = resolved.get(node.start);
        if (symbol !== undefined) {
          const p = node.parent;
          const argument =
            (p?.type === "CallExpression" || p?.type === "NewExpression") &&
            p.callee !== node &&
            !group;
          s.operations.push([
            start,
            end,
            context,
            { kind: "Read", symbol, value: true, argument },
          ]);
        }
        return true;
      }
      case "Literal": {
        const v = node.value;
        if (Object.hasOwn(node, "regex")) {
          emit(node, kind.regexp);
        } else if (typeof v === "bigint") {
          emit(node, kind.bigint);
        } else if (typeof v === "string") {
          if (
            v.isWellFormed() &&
            (node.parent?.type !== "ImportExpression" || group)
          ) {
            pathLiteral(start, v);
          }
          segment(v);
          if (/^[a-zA-Z_$][a-zA-Z0-9_$]{0,78}$/.test(v)) {
            s.uses.push([offsets[node.start], v]);
          }
          emit(node, kind.string);
        } else if (
          v === null ||
          typeof v === "number" ||
          typeof v === "boolean"
        ) {
          emit(
            node,
            v === null
              ? kind.null
              : typeof v === "number"
                ? kind.number
                : kind.boolean,
          );
        } else {
          return false;
        }
        return true;
      }
      case "MemberExpression":
        if (node.computed) {
          emit(node, kind.computed);
          return expression(node.object) && expression(node.property);
        }
        if (node.property.type === "PrivateIdentifier") {
          emit(node, kind.privateField);
          if (!expression(node.object)) {
            return false;
          }
          emit(node.property, kind.privateName);
          return true;
        }
        if (globals.includes(node.property.name)) {
          if (node.object.type === "Identifier") {
            if (["globalThis", "self", "window"].includes(node.object.name)) {
              s.globals.push([offsets[node.start], node.property.name]);
            }
          } else {
            return false;
          }
        }
        emit(node, kind.member);
        if (!expression(node.object)) {
          return false;
        }
        emit(node.property, kind.name);
        s.uses.push([offsets[node.start], node.property.name]);
        return true;
      case "ArrayExpression":
        emit(node, kind.array);
        return node.elements.every((item) => item !== null && expression(item));
      case "ObjectExpression":
        emit(node, kind.object);
        for (const p of node.properties) {
          if (p.type === "SpreadElement") {
            if (!expression(p)) {
              return false;
            }
            members?.push([
              offsets[p.start],
              offsets[p.end],
              "",
              "SpreadOrComputed",
            ]);
            continue;
          }
          emit(p, kind.property);
          if (p.computed || p.key.type === "Literal") {
            if (!expression(p.key)) {
              return false;
            }
          } else if (p.key.type === "Identifier") {
            emit(p.key, kind.name);
          } else {
            return false;
          }
          if (!expression(p.value)) {
            return false;
          }
          if (p.computed) {
            members?.push([
              offsets[p.start],
              offsets[p.end],
              "",
              "SpreadOrComputed",
            ]);
          } else if (
            p.key.type === "Identifier" ||
            (p.key.type === "Literal" && typeof p.key.value === "string")
          ) {
            members?.push([
              offsets[p.start],
              offsets[p.end],
              p.key.type === "Identifier" ? p.key.name : p.key.value,
              "Object",
            ]);
          } else if (
            p.key.type === "Literal" &&
            typeof p.key.value === "number" &&
            Number.isSafeInteger(p.key.value)
          ) {
            members?.push([
              offsets[p.start],
              offsets[p.end],
              String(p.key.value),
              "Object",
            ]);
          } else if (members) {
            return false;
          }
        }
        return true;
      default:
        return false;
    }
  }
  for (const statement of program.body) {
    if (statement.type === "ExpressionStatement" && statement.directive) {
      segment(statement.directive);
      continue;
    }
    const start = offsets[statement.start];
    const end = offsets[statement.end];
    const exported = statement.type === "ExportNamedDeclaration";
    const node =
      exported && statement.declaration ? statement.declaration : statement;
    let owner: Syntax["scope"]["statements"][number][2] = "Skip";
    if (
      node.type === "ImportDeclaration" ||
      node.type === "ExportAllDeclaration" ||
      node.type === "ExportNamedDeclaration"
    ) {
      for (const attribute of node.attributes) {
        segment(attribute.value.value);
      }
      const spec = specs.length;
      const typeOnly =
        node.type === "ImportDeclaration"
          ? node.importKind === "type"
          : node.exportKind === "type";
      if (node.source) {
        const path = node.source.value;
        if (!path.isWellFormed()) {
          return;
        }
        segment(path);
        specs.push([path, typeOnly]);
        s.specs.push(path);
        if (
          !typeOnly &&
          (node.type !== "ImportDeclaration" || !node.specifiers.length)
        ) {
          loads.push(spec);
        }
      }
      if (node.type === "ImportDeclaration") {
        const ids: number[] = [];
        for (const item of node.specifiers) {
          let imported: Syntax["bindings"][number]["imported"];
          if (item.type === "ImportSpecifier") {
            if (item.imported.type !== "Identifier") {
              return;
            }
            imported = { Named: item.imported.name };
          } else {
            imported =
              item.type === "ImportNamespaceSpecifier"
                ? "Namespace"
                : "Default";
          }
          if (imported === "Namespace") {
            namespaceImports.set(item.local.name, spec);
          }
          origins.set(
            item.local.name,
            imported === "Namespace"
              ? "External"
              : {
                  Import: {
                    spec,
                    name: imported === "Default" ? "default" : imported.Named,
                  },
                },
          );
          if (
            typeOnly ||
            (item.type === "ImportSpecifier" && item.importKind === "type")
          ) {
            continue;
          }
          if (!symbol(item.local, s.bindings.length)) {
            return;
          }
          ids.push(s.bindings.length);
          s.bindings.push({ spec, imported });
        }
        if (node.specifiers.length) {
          s.pending_imports.push([spec, ids]);
        }
      } else if (node.type === "ExportAllDeclaration") {
        if (!typeOnly && node.exported) {
          if (node.exported.type !== "Identifier") {
            return;
          }
          owner = { ReExports: [[node.exported.name, { Namespace: spec }]] };
        } else if (!typeOnly) {
          s.stars.push(spec);
        }
      } else {
        const targets: [string, ExportTarget][] = [];
        for (const item of node.specifiers) {
          if (
            item.local.type !== "Identifier" ||
            item.exported.type !== "Identifier"
          ) {
            return;
          }
          const name = item.local.name;
          const alias = item.exported.name;
          if (node.source) {
            reexports.push([alias, [{ Import: { spec, name } }]]);
            if (!typeOnly && item.exportKind !== "type") {
              targets.push([alias, { ReExport: { spec, name } }]);
            }
          } else {
            localTypes.push([alias, [name], true]);
            if (!typeOnly && item.exportKind !== "type") {
              s.scope.local_exports.push([alias, name]);
            }
          }
        }
        owner = node.source ? { ReExports: targets } : "ExportList";
      }
    } else if (node.type === "TSExportAssignment") {
      emit(node, kind.exportAssignment);
      if (!expression(node.expression)) {
        return;
      }
      owner = "Init";
    } else if (
      node.type === "TSImportEqualsDeclaration" &&
      node.importKind === "value"
    ) {
      if (!symbol(node.id, null)) {
        return;
      }
      if (exported) {
        emit(statement, kind.exported);
      }
      emit(node, kind.importEquals);
      emit(node.id, kind.binding);
      const ref = node.moduleReference;
      if (ref.type === "TSExternalModuleReference") {
        emit(ref, kind.externalModule);
        parentheses++;
        if (!expression(ref.expression)) {
          return;
        }
      } else if (ref.type === "TSQualifiedName") {
        emit(ref, kind.qualifiedName);
        if (!expression(ref.left)) {
          return;
        }
        emit(ref.right, kind.name);
      } else if (!expression(ref)) {
        return;
      }
      owner = { Decl: [[node.id.name], exported, []] };
    } else if (node.type === "VariableDeclaration" && node.declare) {
      typeSyntax(node);
      for (const decl of node.declarations) {
        if (
          decl.id.type !== "Identifier" ||
          !symbol(decl.id, null, node.kind)
        ) {
          return;
        }
      }
    } else if (node.type === "ClassDeclaration" && node.declare) {
      if (
        !node.id ||
        !symbol(node.id, null) ||
        node.superClass ||
        node.implements?.length
      ) {
        return;
      }
      typeSyntax(node);
      localTypes.push([node.id.name, [], false]);
    } else if (
      node.type === "TSDeclareFunction" ||
      node.type === "TSImportEqualsDeclaration" ||
      (node.type === "TSModuleDeclaration" &&
        (node.global || node.declare || node.id.type === "Literal"))
    ) {
      typeSyntax(node);
    } else if (
      node.type === "TSInterfaceDeclaration" ||
      node.type === "TSTypeAliasDeclaration"
    ) {
      typeSyntax(node);
      const bases: TypeName[] = [];
      if (node.type === "TSInterfaceDeclaration") {
        for (const base of node.extends) {
          const name = typeName(base.expression, node.typeParameters);
          if (name) {
            bases.push(name);
          }
        }
      } else {
        const parameters = node.typeParameters;
        function collect(part: ESTree.TSType) {
          if (part.type === "TSIntersectionType") {
            part.types.forEach(collect);
          } else if (part.type === "TSTypeReference") {
            const name = typeName(part.typeName, parameters);
            if (name) {
              bases.push(name);
            }
          }
        }
        collect(node.typeAnnotation);
      }
      const pos = offsets[node.id.start];
      const name = restored?.get(pos) ?? node.id.name;
      restored?.delete(pos);
      locals.add(name);
      localTypes.push([name, bases, false]);
    } else if (
      node.type === "FunctionDeclaration" ||
      node.type === "ClassDeclaration"
    ) {
      if (!node.id || !symbol(node.id, null)) {
        return;
      }
      if (exported) {
        emit(statement, kind.exported);
      }
      const members: Member[] = [];
      if (
        (node.type === "FunctionDeclaration" && !functionBody(node)) ||
        (node.type === "ClassDeclaration" && !classBody(node, members))
      ) {
        return;
      }
      owner = { Decl: [[node.id.name], exported, members] };
    } else if (
      (node.type === "TSModuleDeclaration" && !node.global) ||
      node.type === "TSEnumDeclaration"
    ) {
      if (node.id.type !== "Identifier" || !symbol(node.id, null)) {
        return;
      }
      if (exported) {
        emit(statement, kind.exported);
      }
      const members: Member[] = [];
      if (
        node.type === "TSEnumDeclaration"
          ? !enumBody(node, members)
          : !namespaceBody(node, members)
      ) {
        return;
      }
      owner = { Decl: [[node.id.name], exported, members] };
    } else if (node.type === "VariableDeclaration") {
      if (exported) {
        emit(statement, kind.exported);
      }
      const names: string[] = [];
      const members: Member[] = [];
      if (!variables(node, names, members)) {
        return;
      }
      owner = { Decl: [names, exported, members] };
    } else if (node.type === "ExportDefaultDeclaration") {
      emit(node, kind.default);
      const members: Member[] = [];
      const decl = node.declaration;
      if (
        decl.type === "FunctionDeclaration" ||
        decl.type === "ClassDeclaration"
      ) {
        if (
          (decl.id && !symbol(decl.id, null)) ||
          (decl.type === "FunctionDeclaration" && !functionBody(decl)) ||
          (decl.type === "ClassDeclaration" && !classBody(decl, members))
        ) {
          return;
        }
      } else if (!expression(decl)) {
        return;
      }
      owner = { Decl: [["default"], true, members] };
    } else if (execute(node)) {
      owner = "Init";
    } else {
      return;
    }
    s.scope.statements.push([start, end, owner]);
  }
  if (restored?.size) {
    return;
  }
  // Lint strips parentheses from the AST. Runtime parentheses contribute to the hash.
  if (
    stream.length + bytes.length !== s.node_offset &&
    program.tokens.filter((t) => t.value === "(").length !== parentheses
  ) {
    return;
  }
  function origin(name: TypeName, exported = false): Origin {
    if (typeof name !== "string" && !Array.isArray(name)) {
      return name;
    }
    const base = typeof name === "string" ? name : name[0];
    const spec = namespaceImports.get(base);
    if (typeof name !== "string" && spec !== undefined) {
      return { Import: { spec, name: name[1] } };
    }
    return (
      origins.get(base) ??
      (exported || locals.has(base) ? { Local: base } : "External")
    );
  }
  for (const [name, bases, exported] of localTypes) {
    s.types.push([name, bases.map((base) => origin(base, exported))]);
  }
  for (const [index, interfaces, parent] of classes) {
    let base = parent && inner(parent);
    let member: string | null = null;
    if (
      base?.type === "MemberExpression" &&
      !base.computed &&
      base.property.type === "Identifier"
    ) {
      member = base.property.name;
      base = inner(base.object);
    }
    const id =
      base?.type === "Identifier" ? resolved.get(base.start) : undefined;
    let target: Origin = "External";
    if (base?.type === "Identifier") {
      target = origin(member ? [base.name, member] : base.name);
    }
    s.classes.push([
      index,
      interfaces.map((name) => origin(name)),
      parent && [target, id === undefined ? null : [id, member]],
    ]);
  }
  s.types = s.types.concat(reexports);
  s.excluded.sort(([a], [b]) => a - b);
  s.paths.push(...paths);
  const rootStart = s.paths.length;
  s.paths.push(...roots);
  const pathUses = s.paths.map(([pos, name], i) => [
    pos,
    name,
    i >= rootStart,
    null,
  ]);
  for (const [pos, folder] of folders) {
    s.paths.push([pos, folder]);
  }
  return {
    specs,
    bindings: s.bindings,
    stars: s.stars,
    loads,
    tests,
    paths: [...pathUses, ...folders],
    result: extract(s, Buffer.concat([bytes, Buffer.from(stream)])),
  };
}

function capture({ sourceCode, filename }: Context): Visitor {
  return {
    Program(program) {
      const path = filename + ".positions";
      const restored =
        process.env.RIPPLE_RETRY === "1"
          ? new Map<number, string>(JSON.parse(readFileSync(path, "utf8")))
          : undefined;
      const facts = analyze(
        sourceCode,
        program,
        JSON.parse(process.env.RIPPLE_POLICY!),
        restored,
      );
      if (facts) {
        const { rawJSON } = JSON as JSON & { rawJSON(value: string): unknown };
        writeFileSync(
          filename + ".json",
          JSON.stringify({ Parsed: facts }, (_, value) =>
            typeof value === "bigint" ? rawJSON(value.toString()) : value,
          ),
        );
      }
    },
  };
}

export default {
  meta: { name: "ripple" },
  rules: { capture: { create: capture } },
};
