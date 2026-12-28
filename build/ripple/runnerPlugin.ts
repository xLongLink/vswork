/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context, ESTree, Reference, Visitor } from "./parserTypes.ts";
import { writeFileSync } from "node:fs";

function valueReference(ref: Reference) {
  if (ref.isValueReference === undefined) {
    return undefined;
  }
  if (ref.init || !ref.isValueReference) {
    return false;
  }
  for (
    let node: ESTree.Node | null | undefined = ref.identifier;
    node;
    node = node.parent
  ) {
    if (
      node.type === "TSTypeQuery" ||
      node.type === "TSPropertySignature" ||
      node.type === "TSMethodSignature"
    ) {
      return false;
    }
  }
  return true;
}

export function isModulePath(value: string, aliases: string[]) {
  const size = Buffer.byteLength(value);
  return (
    size > 3 &&
    size < 240 &&
    (value.startsWith("./") ||
      value.startsWith("../") ||
      aliases.some((prefix) => value.startsWith(prefix))) &&
    !/[\t\n\f\r *${]/.test(value)
  );
}

export function moduleReferences(
  source: Context["sourceCode"],
  namespaceBindings?: Set<number>,
) {
  const { scopes, globalScope } = source.scopeManager;
  // CommonJS wraps the program in a function scope.
  const root =
    scopes.find(
      (scope) =>
        scope.type === "module" ||
        (scope.type === "function" && scope.block.type === "Program"),
    ) ?? globalScope!;
  const references = new Map<number, Reference[]>();
  const bindings = [...root.variables];
  if (namespaceBindings) {
    for (const scope of root.childScopes) {
      if (scope.block.type === "TSModuleDeclaration") {
        for (const variable of scope.variables) {
          const id = variable.identifiers[0];
          if (id) {
            namespaceBindings.add(id.start);
            bindings.push(variable);
          }
        }
      }
    }
  }
  for (const variable of bindings) {
    const id = variable.identifiers[0];
    if (!id) {
      continue;
    }
    const spec = id.parent!;
    if (
      (spec.type === "ImportSpecifier" && spec.importKind === "type") ||
      (spec.parent?.type === "ImportDeclaration" &&
        spec.parent.importKind === "type")
    ) {
      continue;
    }
    const uses: Reference[] = [];
    for (const ref of variable.references) {
      const value = valueReference(ref);
      if (value === undefined) {
        return null;
      }
      if (value) {
        uses.push(ref);
      }
    }
    references.set(id.start, uses);
  }
  // Lint gives the inner class name its own scope. Both bindings refer to
  // the same declaration; a named class expression has no outer binding.
  for (const scope of root.childScopes) {
    if (
      scope.type === "class" &&
      scope.block.type === "ClassDeclaration" &&
      scope.block.id
    ) {
      const id = scope.block.id;
      const inner = scope.set.get(id.name);
      const outer = root.set.get(id.name)?.identifiers[0];
      if (inner && outer) {
        references
          .get(outer.start)
          ?.push(...inner.references.filter(valueReference));
      }
    }
  }
  return references;
}

// Runners have no declaration graph. Only their runtime dependencies and the
// property names they use participate in selection.
function capture({ sourceCode, filename }: Context): Visitor {
  const { aliases, loaders } = JSON.parse(process.env.RIPPLE_POLICY!) as {
    aliases: string[];
    loaders: string[];
  };
  const imports: string[] = [];
  const dynamic: string[] = [];
  const paths: string[] = [];
  const names = new Set<string>();
  const excluded = new Set<ESTree.Node>();
  let references: ReturnType<typeof moduleReferences>;
  let supported = true;

  function runtime(node: ESTree.Node) {
    for (
      let current: ESTree.Node | null | undefined = node;
      current;
      current = current.parent
    ) {
      if (excluded.has(current)) {
        return false;
      }
    }
    return true;
  }
  function exclude(node: ESTree.Node) {
    excluded.add(node);
  }
  function parenthesized(node: ESTree.Node) {
    const open = sourceCode.getTokenBefore(node);
    return (
      open?.value === "(" && sourceCode.getTokenBefore(open)?.value === "("
    );
  }
  function literal(node: ESTree.Node, value: string) {
    if (!runtime(node)) {
      return;
    }
    if (
      node.type === "Literal" &&
      /^[a-zA-Z_$][a-zA-Z0-9_$]{0,78}$/.test(value)
    ) {
      names.add(value);
    }
    if (node.parent?.type === "ImportExpression" && !parenthesized(node)) {
      return;
    }
    if (isModulePath(value, aliases)) {
      paths.push(value);
    }
  }
  return {
    Program(program) {
      for (const statement of program.body) {
        switch (statement.type) {
          case "ImportDeclaration":
            exclude(statement);
            break;
          case "ExportAllDeclaration":
            exclude(statement);
            break;
          case "ExportNamedDeclaration":
            if (!statement.declaration || statement.exportKind === "type") {
              exclude(statement);
            }
            break;
          case "ExpressionStatement":
            if (typeof (statement as ESTree.Directive).directive === "string") {
              exclude(statement);
            }
            break;
        }
      }
    },
    ImportDeclaration(node) {
      if (node.importKind === "type") {
        return;
      }
      const loaded =
        !node.specifiers.length ||
        node.specifiers.some((spec) => {
          if (spec.type === "ImportSpecifier" && spec.importKind === "type") {
            return false;
          }
          references ??= moduleReferences(sourceCode);
          const uses = references?.get(spec.local.start);
          if (!uses) {
            supported = false;
            return false;
          }
          return uses.some((ref) => {
            for (
              let node: ESTree.Node | null | undefined = ref.identifier;
              node;
              node = node.parent
            ) {
              if (node.type === "ClassDeclaration" && node.declare) {
                return false;
              }
            }
            return true;
          });
        });
      if (loaded) {
        imports.push(node.source.value);
      }
    },
    ExportAllDeclaration(node) {
      if (node.exportKind !== "type") {
        imports.push(node.source.value);
      }
    },
    ExportNamedDeclaration(node) {
      if (node.source && node.exportKind !== "type") {
        imports.push(node.source.value);
      }
    },
    ImportExpression(node) {
      if (
        node.source.type === "Literal" &&
        typeof node.source.value === "string" &&
        runtime(node) &&
        !parenthesized(node.source)
      ) {
        dynamic.push(node.source.value);
      }
    },
    CallExpression(node) {
      let callee = node.callee;
      while (
        callee.type === "TSNonNullExpression" ||
        callee.type === "TSAsExpression" ||
        callee.type === "TSSatisfiesExpression" ||
        callee.type === "TSInstantiationExpression"
      ) {
        callee = callee.expression;
      }
      const name =
        callee.type === "Identifier"
          ? callee.name
          : callee.type === "MemberExpression" &&
              !callee.computed &&
              callee.property.type === "Identifier"
            ? callee.property.name
            : undefined;
      const arg = node.arguments[0];
      if (
        name &&
        arg?.type === "Literal" &&
        typeof arg.value === "string" &&
        runtime(node) &&
        !parenthesized(arg) &&
        !(callee.type === "Identifier" && (name === "test" || name === "it")) &&
        ((callee.type === "Identifier" && name === "require") ||
          loaders.includes(name))
      ) {
        dynamic.push(arg.value);
      }
    },
    MemberExpression(node) {
      if (
        !node.computed &&
        node.property.type === "Identifier" &&
        runtime(node)
      ) {
        names.add(node.property.name);
      }
    },
    Property(node) {
      if (
        node.parent?.type === "ObjectPattern" &&
        !node.computed &&
        runtime(node)
      ) {
        if (node.key.type === "Identifier") {
          names.add(node.key.name);
        } else if (node.key.type === "Literal") {
          names.add(String(node.key.value));
        }
      }
    },
    Literal(node) {
      if (typeof node.value === "string") {
        literal(node, node.value);
      }
    },
    TemplateLiteral(node) {
      if (!node.expressions.length) {
        literal(node, node.quasis[0].value.cooked ?? "");
      }
    },
    TSTypeAnnotation: exclude,
    TSTypeParameterDeclaration: exclude,
    TSTypeParameterInstantiation: exclude,
    TSInterfaceDeclaration: exclude,
    TSTypeAliasDeclaration: exclude,
    TSClassImplements: exclude,
    TSIndexSignature: exclude,
    TSDeclareFunction: exclude,
    Decorator() {
      // The lint AST folds decorators into their declarations, changing ownership.
      supported = false;
    },
    ClassDeclaration(node) {
      if (node.declare) {
        exclude(node);
      }
    },
    VariableDeclaration(node) {
      if (node.declare) {
        exclude(node);
      }
    },
    TSEnumDeclaration(node) {
      if (node.declare) {
        exclude(node);
      }
    },
    PropertyDefinition(node) {
      if (node.declare) {
        exclude(node);
      }
    },
    TSAbstractPropertyDefinition: exclude,
    TSModuleDeclaration(node) {
      if (
        node.declare ||
        node.kind === "global" ||
        node.id.type === "Literal"
      ) {
        exclude(node);
      }
    },
    TSAsExpression(node) {
      exclude(node.typeAnnotation);
    },
    TSSatisfiesExpression(node) {
      exclude(node.typeAnnotation);
    },
    TSTypeAssertion(node) {
      exclude(node.typeAnnotation);
    },
    "Program:exit"() {
      if (supported) {
        writeFileSync(
          filename + ".json",
          JSON.stringify({
            specs: [...imports, ...dynamic, ...paths],
            names: [...names],
          }),
        );
      }
    },
  };
}

export default {
  meta: { name: "ripple" },
  rules: { capture: { create: capture } },
};
