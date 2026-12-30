/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

export function extensionProjectName(project: string) {
    return path.posix.dirname(project.replace(/^(.*\/)?extensions\//i, '')).replace(/\//g, '-');
}

export const extensionProjects = [
    'web/extensions/configuration-editing/tsconfig.json',
    'web/extensions/css-language-features/client/tsconfig.json',
    'web/extensions/css-language-features/server/tsconfig.json',
    'web/extensions/emmet/tsconfig.json',
    'web/extensions/git/tsconfig.json',
    'web/extensions/git-base/tsconfig.json',
    'web/extensions/github/tsconfig.json',
    'web/extensions/github-authentication/tsconfig.json',
    'web/extensions/grunt/tsconfig.json',
    'web/extensions/gulp/tsconfig.json',
    'web/extensions/html-language-features/client/tsconfig.json',
    'web/extensions/html-language-features/server/tsconfig.json',
    'web/extensions/ipynb/tsconfig.json',
    'web/extensions/jake/tsconfig.json',
    'web/extensions/json-language-features/client/tsconfig.json',
    'web/extensions/json-language-features/server/tsconfig.json',
    'web/extensions/markdown-language-features/tsconfig.json',
    'web/extensions/markdown-math/tsconfig.json',
    'web/extensions/merge-conflict/tsconfig.json',
    'web/extensions/mermaid-markdown-features/tsconfig.json',
    'web/extensions/terminal-suggest/tsconfig.json',
    'web/extensions/microsoft-authentication/tsconfig.json',
    'web/extensions/notebook-renderers/tsconfig.json',
    'web/extensions/npm/tsconfig.json',
    'web/extensions/pdf-preview/tsconfig.json',
    'web/extensions/php-language-features/tsconfig.json',
    'web/extensions/references-view/tsconfig.json',
    'web/extensions/search-result/tsconfig.json',
    'web/extensions/simple-browser/tsconfig.json',
    'web/extensions/tunnel-forwarding/tsconfig.json',
    'web/extensions/typescript-language-features/web/tsconfig.json',
    'web/extensions/typescript-language-features/tsconfig.json',
    'web/extensions/vscode-api-tests/tsconfig.json',
    'web/extensions/vscode-colorize-tests/tsconfig.json',
    'web/extensions/vscode-colorize-perf-tests/tsconfig.json',
    'web/extensions/vscode-test-resolver/tsconfig.json'
];

export const extensionNames = new Set(extensionProjects.map((file) => file.split('/')[2]));
