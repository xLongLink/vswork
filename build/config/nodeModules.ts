/* SPDX-License-Identifier: MIT */

const exclude = [
    'nan/**',
    'fsevents/{binding.gyp,fsevents.cc}',
    'fsevents/{build,src,test}/**',
    '@vscode/{spdlog,deviceid}/{binding.gyp,*.yml}',
    '@vscode/{spdlog,deviceid}/{build,deps,src,test}/**',
    '@vscode/{fs-copyfile,windows-mutex,windows-process-tree,windows-registry,native-watchdog}/binding.gyp',
    '@vscode/{fs-copyfile,windows-mutex,windows-process-tree,windows-registry,native-watchdog}/{build,src}/**',
    '@vscode/sqlite3/binding.gyp',
    '@vscode/sqlite3/{benchmark,cloudformation,deps,test,build,src}/**',
    '@vscode/windows-process-tree/{tsconfig,tslint}.json',
    '@vscode/tree-sitter-wasm/wasm/tree-sitter-*.wasm',
    '{native-keymap,native-is-elevated}/binding.gyp',
    '{native-keymap,native-is-elevated}/{build,src,deps}/**',
    '@vscode/vsce-sign/**',
    '{windows-foreground-love,kerberos}/binding.gyp',
    '{windows-foreground-love,kerberos}/{build,src}/**',
    'kerberos/node_modules/**',
    'cpu-features/**',
    // WebSocket uses JS fallbacks. Foreign prebuilds break Windows resource editing.
    '{utf-8-validate,bufferutil,@parcel/watcher}/binding.gyp',
    '{utf-8-validate,bufferutil,@parcel/watcher}/{build,prebuilds,src}/**',
    'ssh2/lib/protocol/crypto/binding.gyp',
    'ssh2/lib/protocol/crypto/{build,src}/**',
    'ssh2/util/**',
    'ssh2/install.js',
    'ssh2/.github/**',
    'ssh2/.eslint*',
    'ssh2/SFTP.md',
    'node-pty/binding.gyp',
    'node-pty/{build,src,tools,deps,scripts,third_party}/**',
    'node-pty/lib/*.test.js',
    'vsda/**',
    '@vscode/policy-watcher/{build,src}/**',
    '@vscode/policy-watcher/.husky/**',
    '@vscode/policy-watcher/{binding.gyp,README.md,index.d.ts}',
    '@vscode/windows-ca-certs/**/*',
    '@vscode/node-addon-api/**/*',
    '{node-addon-api,prebuild-install}/**/*',
    '**/{docs,example,examples,test,tests,_manifest}/**',
    '**/{History,CHANGELOG,README,readme,CODE_OF_CONDUCT,SUPPORT,CONTRIBUTING}.md',
    '**/readme.markdown',
    '**/*.ts',
    'typescript/lib/{tsc,typescriptServices,tsserverlibrary}.js',
    'jschardet/index.js',
    'jschardet/src/**',
    'jschardet/dist/jschardet.js',
    'es6-promise/lib/**',
    'vscode-textmate/webpack.config.js',
    'zone.js/dist/**',
    '@xterm/xterm/src/**',
    '@xterm/xterm/tsconfig.all.json',
    '@xterm/xterm-addon-*/{src,fixtures,out,out-test}/**',
    // Packaging adds only the SDK and proxy resolver binaries for the target.
    '@github/copilot/**',
    '@github/copilot-{darwin,linux,linuxmusl,win32}-{arm64,x64}/**',
    '@microsoft/copilot-sdk-{darwin,linux,linuxmusl,win32}-{arm64,x64}/**',
    '@vscode/os-proxy-resolver-darwin-{arm64,x64}/**',
    '@vscode/os-proxy-resolver-linux-arm-gnueabihf/**',
    '@vscode/os-proxy-resolver-linux-{arm64,x64}-{gnu,musl}/**',
    '@vscode/os-proxy-resolver-win32-{arm64,x64}-msvc/**',
    // Copilot runs over stdio without in-process FFI.
    'koffi/**',
    '@koromix/koffi-*/**',
    'es5-ext/**' // Quarantined protestware (sonatype-2022-2248).
];

const include = [
    '{fsevents,windows-foreground-love,kerberos}/**/*.node',
    '@vscode/{spdlog,deviceid,fs-copyfile,sqlite3,windows-registry,native-watchdog}/build/Release/*.node',
    '@vscode/{windows-mutex,windows-process-tree,windows-ca-certs}/**/*.node',
    '@vscode/tree-sitter-wasm/wasm/tree-sitter-{typescript,regex,ini,css,powershell,bash}.wasm',
    '{native-keymap,native-is-elevated,@parcel/watcher}/build/Release/*.node',
    '@vscode/vsce-sign/src/main.{d.ts,js}',
    '@vscode/vsce-sign/package.json',
    '@vscode/vsce-sign/bin/**',
    'node-pty/build/Release/spawn-helper',
    'node-pty/build/Release/*.{exe,dll,node}',
    'node-pty/build/Release/conpty/{conpty.dll,OpenConsole.exe}',
    'vsda/{index.js,index.d.ts,package.json}',
    'vsda/build/Release/vsda.node',
    'vsda/rust/{web,bundler}/**',
    '@vscode/policy-watcher/build/Release/vscode-policy-watcher.node',
    '@vscode/windows-ca-certs/package.json',
    'typescript/lib/lib*.d.ts',
    'zone.js/dist/zone-node.js'
];

const windowsOnly = [
    '@vscode/{windows-mutex,windows-process-tree,windows-registry}/**/*.node',
    '@vscode/{windows-mutex,windows-process-tree,windows-registry}/{*.md,package.json}',
    '@vscode/windows-mutex/index.js',
    '@vscode/windows-process-tree/lib/**',
    '@vscode/windows-process-tree/LICENSE',
    '@vscode/windows-registry/dist/**',
    '@vscode/windows-registry/*.txt'
];

export function nodeModuleGlobs(platform = process.platform) {
    const omit =
        platform === 'win32'
            ? ['@anthropic-ai/claude-agent-sdk/vendor/audio-capture/*-{darwin,linux}/**']
            : windowsOnly;
    return [
        '**',
        ...exclude.map((pattern) => `!**/node_modules/${pattern}`),
        ...include.map((pattern) => `**/node_modules/${pattern}`),
        ...omit.map((pattern) => `!**/node_modules/${pattern}`)
    ];
}
