/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "node:path";

export function extensionProjectName(project: string) {
  return path.posix
    .dirname(project.replace(/^(.*\/)?extensions\//i, ""))
    .replace(/\//g, "-");
}

export const extensionProjects = [
  "src/extensions/configuration-editing/tsconfig.json",
  "src/extensions/css-language-features/client/tsconfig.json",
  "src/extensions/css-language-features/server/tsconfig.json",
  "src/extensions/debug-auto-launch/tsconfig.json",
  "src/extensions/debug-server-ready/tsconfig.json",
  "src/extensions/emmet/tsconfig.json",
  "src/extensions/extension-editing/tsconfig.json",
  "src/extensions/git/tsconfig.json",
  "src/extensions/git-base/tsconfig.json",
  "src/extensions/github/tsconfig.json",
  "src/extensions/github-authentication/tsconfig.json",
  "src/extensions/grunt/tsconfig.json",
  "src/extensions/gulp/tsconfig.json",
  "src/extensions/html-language-features/client/tsconfig.json",
  "src/extensions/html-language-features/server/tsconfig.json",
  "src/extensions/ipynb/tsconfig.json",
  "src/extensions/jake/tsconfig.json",
  "src/extensions/json-language-features/client/tsconfig.json",
  "src/extensions/json-language-features/server/tsconfig.json",
  "src/extensions/markdown-language-features/tsconfig.json",
  "src/extensions/markdown-math/tsconfig.json",
  "src/extensions/merge-conflict/tsconfig.json",
  "src/extensions/mermaid-markdown-features/tsconfig.json",
  "src/extensions/terminal-suggest/tsconfig.json",
  "src/extensions/microsoft-authentication/tsconfig.json",
  "src/extensions/notebook-renderers/tsconfig.json",
  "src/extensions/npm/tsconfig.json",
  "src/extensions/pdf-preview/tsconfig.json",
  "src/extensions/php-language-features/tsconfig.json",
  "src/extensions/references-view/tsconfig.json",
  "src/extensions/search-result/tsconfig.json",
  "src/extensions/simple-browser/tsconfig.json",
  "src/extensions/tunnel-forwarding/tsconfig.json",
  "src/extensions/typescript-language-features/web/tsconfig.json",
  "src/extensions/typescript-language-features/tsconfig.json",
  "src/extensions/vscode-api-tests/tsconfig.json",
  "src/extensions/vscode-colorize-tests/tsconfig.json",
  "src/extensions/vscode-colorize-perf-tests/tsconfig.json",
  "src/extensions/vscode-test-resolver/tsconfig.json",

  ".vscode/extensions/vscode-selfhost-test-provider/tsconfig.json",
  ".vscode/extensions/vscode-selfhost-import-aid/tsconfig.json",
  ".vscode/extensions/vscode-pr-pinger/tsconfig.json",
];
