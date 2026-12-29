/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import Module from "node:module";

interface NodeModuleHooks {
  _load: (
    request: string,
    parent: { filename: string },
    isMain: boolean,
    ...rest: unknown[]
  ) => unknown;
  _resolveLookupPaths: (request: string, parent: unknown) => string[] | null;
  _resolveFilename: (
    request: string,
    parent: unknown,
    isMain: boolean,
    options?: { paths?: string[] },
  ) => string;
  _nodeModulePaths: (directory: string) => string[];
}

export const nodeModuleHooks = Module as typeof Module & NodeModuleHooks;
