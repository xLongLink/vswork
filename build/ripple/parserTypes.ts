/* SPDX-License-Identifier: MIT */

import type * as ESTree from "@oxc-project/types";

export type { ESTree };

export interface Reference {
  identifier: ESTree.IdentifierReference;
  init?: boolean;
  isValueReference?: boolean;
}

interface Variable {
  identifiers: ESTree.BindingIdentifier[];
  references: Reference[];
}

interface Scope {
  type: string;
  block: ESTree.Node;
  variables: Variable[];
  childScopes: Scope[];
  set: Map<string, Variable>;
}

interface Token extends ESTree.Span {
  value: string;
  type: string;
}

export interface Context {
  filename: string;
  sourceCode: {
    hasBOM: boolean;
    text: string;
    scopeManager: { scopes: Scope[]; globalScope: Scope | null };
    visitorKeys: Record<string, string[]>;
    getTokens(node: ESTree.Node): Token[];
    getTokensBetween(left: ESTree.Node, right: ESTree.Node): Token[];
    getFirstToken(
      node: ESTree.Node,
      options?: number | { filter(token: Token): boolean },
    ): Token | null;
    getLastToken(node: ESTree.Node): Token | null;
    getTokenBefore(node: ESTree.Span, skip?: number): Token | null;
    getTokenAfter(node: ESTree.Span, skip?: number): Token | null;
  };
}

export type ParsedProgram = ESTree.Program & { tokens: Token[] };

export type Visitor = {
  [Node in ESTree.Node as Node["type"]]?: (
    node: Node extends ESTree.Program ? ParsedProgram : Node,
  ) => void;
} & { "Program:exit"?: () => void };
