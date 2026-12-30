/* SPDX-License-Identifier: MIT */

const packages = [
    '@microsoft/1ds-core-js',
    '@microsoft/1ds-post-js',
    '@vscode/diff',
    '@vscode/iconv-lite-umd',
    '@vscode/tree-sitter-wasm',
    '@vscode/vscode-languagedetection',
    '@xterm/addon-clipboard',
    '@xterm/addon-image',
    '@xterm/addon-ligatures',
    '@xterm/addon-progress',
    '@xterm/addon-search',
    '@xterm/addon-serialize',
    '@xterm/addon-unicode11',
    '@xterm/addon-webgl',
    '@xterm/xterm',
    'jschardet',
    'katex',
    'socket.io-client',
    'tas-client',
    'vscode-oniguruma',
    'vscode-textmate'
] as const;

export function webDependencies(versions: Record<(typeof packages)[number], string>) {
    return Object.fromEntries(packages.map((name) => [name, versions[name]]));
}
