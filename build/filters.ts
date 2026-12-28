/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Hygiene works by creating cascading subsets of all our files and
 * passing them through a sequence of checks. Here are the current subsets,
 * named according to the checks performed on them. Each subset contains
 * the following one, as described in mathematical notation:
 *
 * all ⊃ eol ⊇ indentation ⊃ copyright ⊃ typescript
 */

export const all = Object.freeze<string[]>([
	'*',
	'build/**/*',
	'build/scripts/**/*',
	'src/**/*',
	'!src/*/dist/**',
	'!src/core/src/common/yaml-parser.js',
	'test/**/*',
	'!src/cli/**/*',
	'!src/resources/**/*',
	'!src/desktop/packaging/**/*',
	'!build/runtimes/**/*',
	'!out*/**',
	'!src/extensions/**/out*/**',
	'!src/extensions/**/*-out/**',
	'!src/extensions/simple-browser/media/codicon.css',
	'!test/**/out/**',
	'!test/monaco/dist/**/*.js',
	'!build/vite/dist/**',
	'!build/ripple/target/**',
	'!**/node_modules/**',
	'!**/*.js.map',
	'!src/core/src/common/jsonc-parser.js',
	'!**/*.tsbuildinfo',
]);

export const unicodeFilter = Object.freeze<string[]>([
	'**',

	'!**/ThirdPartyNotices.txt',
	'!**/ThirdPartyNotices.cli.txt',
	'!**/LICENSE.{txt,rtf}',
	'!LICENSES.chromium.html',
	'!**/LICENSE',

	'!**/*.{dll,exe,png,bmp,jpg,gif,webp,scpt,cur,ttf,woff,eot,template,ico,icns,opus,wasm}',
	'!**/test/**',
	'!src/*/tests/**',
	'!**/*.test.ts',
	'!**/*.{d.ts,json,md}',
	'!**/*.mp3',
	'!**/*.tiff',
	'!**/*.provisionprofile',

	'!src/desktop/packaging/win32/**',
	'!src/extensions/markdown-language-features/notebook-out/*.js',
	'!src/extensions/markdown-language-features/markdown-editor-out/*.js',
	'!src/extensions/markdown-math/notebook-out/**',
	'!src/extensions/mermaid-markdown-features/webview-out/**',
	'!src/extensions/ipynb/notebook-out/**',
	'!src/extensions/notebook-renderers/renderer-out/**',
	'!src/extensions/php-language-features/src/features/phpGlobalFunctions.ts',
	'!src/extensions/terminal-suggest/src/completions/upstream/**',
	'!src/extensions/typescript-language-features/test-workspace/**',
	'!src/extensions/vscode-api-tests/testWorkspace/**',
	'!src/extensions/vscode-api-tests/testWorkspace2/**',
	'!src/extensions/**/dist/**',
	'!src/extensions/**/out/**',
	'!src/extensions/**/snippets/**',
	'!src/extensions/**/colorize-fixtures/**',
	'!src/extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',


	'!src/core/src/browser/dompurify/**',
	'!src/workbench/src/services/keybinding/browser/keyboardLayouts/**',
	'!src/workbench/src/contrib/terminal/common/scripts/psreadline/**',

	// Files with licences
	'!src/platform/src/endpoint/common/licenseAgreement.ts',
]);

export const indentationFilter = Object.freeze<string[]>([
	'**',

	// except specific files
	'!**/ThirdPartyNotices.txt',
	'!**/ThirdPartyNotices.cli.txt',
	'!**/LICENSE.{txt,rtf}',
	'!LICENSES.chromium.html',
	'!**/LICENSE',
	'!**/*.mp3',
	'!src/core/src/browser/dompurify/*',
	'!src/core/src/common/lit-html/**',
	'!src/core/src/common/signals-core/**',
	'!src/core/src/common/marked/marked.js',
	'!src/core/src/common/semver/semver.js',
	'!src/core/src/node/terminateProcess.sh',
	'!src/core/src/node/cpuUsage.sh',
	'!src/editor/src/common/languages/highlights/*.scm',
	'!src/editor/src/common/languages/injections/*.scm',
	'!test/unit/assert.js',
	'!src/desktop/packaging/linux/snap/electron-launch',
	'!build/ext.js',
	'!src/desktop/packaging/darwin/patch-dmg.py',
	'!product.overrides.json',
	'!src/platform/src/endpoint/common/licenseAgreement.ts',

	// except specific folders
	'!test/automation/out/**',
	'!test/monaco/out/**',
	'!test/smoke/out/**',
	'!src/extensions/terminal-suggest/src/shell/zshBuiltinsCache.ts',
	'!src/extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',
	'!src/extensions/terminal-suggest/src/completions/upstream/**',
	'!src/extensions/typescript-language-features/test-workspace/**',
	'!src/extensions/typescript-language-features/resources/walkthroughs/**',
	'!src/extensions/typescript-language-features/package-manager/node-maintainer/**',
	'!src/extensions/markdown-math/notebook-out/**',
	'!src/extensions/ipynb/notebook-out/**',
	'!src/extensions/vscode-api-tests/testWorkspace/**',
	'!src/extensions/vscode-api-tests/testWorkspace2/**',
	'!src/editor/packaging/**',
	'!src/desktop/packaging/win32/**',
	'!build/checker/**',
	'!src/workbench/src/contrib/terminal/common/scripts/psreadline/**',

	// except multiple specific files
	'!**/package.json',
	'!**/package-lock.json',
	'!**/bun.lock',
	'!**/Cargo.lock',

	// except multiple specific folders
	'!**/codicon/**',
	'!**/fixtures/**',
	'!**/lib/**',
	'!src/extensions/**/dist/**',
	'!src/extensions/**/out/**',
	'!src/extensions/**/snippets/**',
	'!src/extensions/**/syntaxes/**',
	'!src/extensions/**/themes/**',
	'!src/extensions/**/colorize-fixtures/**',


	// except specific file types
	'!src/*/src/*/**/*.d.ts',
	'!src/typings/**/*.d.ts',
	'!src/extensions/**/*.d.ts',
	'!**/*.{svg,exe,png,bmp,jpg,gif,webp,scpt,bat,cmd,cur,ttf,woff,eot,md,ps1,psm1,template,yaml,yml,d.ts.recipe,ico,icns,plist,opus,admx,adml,wasm}',
	'!build/{lib,download,linux,darwin}/**/*.js',
	'!build/**/*.sh',
	'!build/npm/headers/**',
	'!**/Dockerfile',
	'!**/Dockerfile.*',
	'!**/*.Dockerfile',
	'!**/*.dockerfile',
	'!**/*.tiff',

	// except for built files
	'!src/extensions/mermaid-markdown-features/webview-out/*.js',
	'!src/extensions/markdown-language-features/media/*.js',
	'!src/extensions/markdown-language-features/markdown-editor-out/*.js',
	'!src/extensions/markdown-language-features/notebook-out/*.js',
	'!src/extensions/markdown-math/notebook-out/*.js',
	'!src/extensions/ipynb/notebook-out/**',
	'!src/extensions/notebook-renderers/renderer-out/*.js',
	'!src/extensions/simple-browser/media/*.js',
]);

export const copyrightFilter = Object.freeze<string[]>([
	'**',
	'!**/*.desktop',
	'!**/*.json',
	'!**/*.jsonc',
	'!**/*.jsonl',
	'!**/*.html',
	'!**/*.template',
	'!**/*.md',
	'!**/*.bat',
	'!**/*.cmd',
	'!**/*.ico',
	'!**/*.gif',
	'!**/*.webp',
	'!**/*.opus',
	'!**/*.mp3',
	'!**/*.icns',
	'!**/*.xml',
	'!**/*.sh',
	'!**/*.zsh',
	'!**/*.fish',
	'!**/*.txt',
	'!**/*.xpm',
	'!**/*.opts',
	'!**/*.disabled',
	'!**/*.code-workspace',
	'!**/*.js.map',
	'!**/*.wasm',
	'!**/*.tiff',
	'!**/*.provisionprofile',
	'!**/*.toml',
	'!**/Cargo.lock',
	'!build/**/*.init',
	'!src/desktop/packaging/darwin/patch-dmg.py',
	'!src/desktop/packaging/linux/libcxx-fetcher.*',
	'!build/npm/headers/**',
	'!src/desktop/packaging/linux/snap/snapcraft.yaml',
	'!src/resources/win32/bin/code.js',
	'!src/resources/completions/**',
	'!src/extensions/configuration-editing/build/inline-allOf.ts',
	'!src/extensions/markdown-language-features/media/highlight.css',
	'!src/extensions/markdown-math/notebook-out/**',
	'!src/extensions/ipynb/notebook-out/**',
	'!src/extensions/simple-browser/media/codicon.css',
	'!src/extensions/terminal-suggest/src/completions/upstream/**',
	'!src/extensions/typescript-language-features/node-maintainer/**',
	'!src/extensions/html-language-features/server/src/modes/typescript/*',
	'!src/extensions/*/server/bin/*',
	'!src/workbench/src/contrib/terminal/common/scripts/psreadline/**',
	'!src/extensions/mermaid-markdown-features/webview-out/**',

	// vendored third-party libraries
	'!src/core/src/common/lit-html/**',
	'!src/core/src/common/signals-core/**',

]);

export const tsFormattingFilter = Object.freeze<string[]>([
	'src/**/*.ts',
	'!src/*/dist/**',
	'test/**/*.ts',
	'!src/*/src/*/**/*.d.ts',
	'!src/typings/**/*.d.ts',
	'!src/extensions/**/*.d.ts',
	'!**/fixtures/**',
	'!**/typings/**',
	'!**/node_modules/**',
	'!src/extensions/**/colorize-fixtures/**',
	'!src/extensions/vscode-api-tests/testWorkspace/**',
	'!src/extensions/vscode-api-tests/testWorkspace2/**',
	'!src/extensions/**/*.test.ts',
	'!src/extensions/html-language-features/server/lib/jquery.d.ts',
	'!src/extensions/terminal-suggest/src/shell/zshBuiltinsCache.ts',
	'!src/extensions/terminal-suggest/src/shell/fishBuiltinsCache.ts',

]);

export const lintExcludedSources = [
	// Test inputs, including deliberately invalid programs.
	'**/fixtures/**',
	'src/extensions/**/colorize-fixtures/**',
	'src/extensions/{css,html}-language-features/server/**/pathCompletionFixtures/**',
	'src/extensions/typescript-language-features/test-workspace/**',
	'src/extensions/vscode-api-tests/testWorkspace/**',
	// Generated sources and vendored libraries.
	'src/extensions/html-language-features/server/lib/jquery.d.ts',
	'src/extensions/terminal-suggest/src/completions/{upstream/**,index.d.ts}',
	'src/extensions/terminal-suggest/src/shell/{fish,zsh}BuiltinsCache.ts',
	'src/core/src/browser/dompurify/dompurify.{js,d.ts}',
	'src/core/src/common/jsonc-parser.{js,d.ts}',
	'src/core/src/common/marked/marked.{js,d.ts}',
	'src/core/src/common/semver/semver.{js,d.ts}',
	'src/core/src/common/yaml-parser.{js,d.ts}',
	'src/core/src/common/{lit-html,signals-core}/**',
	'src/workbench/src/contrib/debug/common/debugProtocol.d.ts',
	'src/core/tests/common/filters.perf.data.js',
	'test/unit/assert.js',
];

export const lintFilter = Object.freeze<string[]>([
	'**/*.{js,cjs,mjs,ts,tsx,mts,cts}',
	...lintExcludedSources.map(pattern => '!' + pattern),
]);

export const stylelintFilter = Object.freeze<string[]>([
	'src/*/src/**/*.css',
	'src/*/tests/**/*.css',
	'src/extensions/**/*.css',
	'!src/extensions/**/node_modules/**',
	'!src/extensions/**/test/**',
	'!src/extensions/**/test-data/**',
	'!src/extensions/**/testData/**',
]);
