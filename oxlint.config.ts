/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { LintConfig, LintOverride } from './build/lint/config/types.ts';
import { lintExcludedSources } from './build/filters.ts';
import { correctnessExceptions } from './build/lint/config/correctnessExceptions.ts';
import { explicitAnyExclusions } from './build/lint/config/explicitAnyExclusions.ts';
import { importPatterns } from './build/lint/config/importPatterns.ts';

const restrictedGlobals = ['name', 'length', 'event', 'closed', 'external', 'status', 'origin', 'orientation', 'context'];
const windowHint = 'to support multi-window scenarios. Resolve targetWindow with DOM.getWindow(element) or DOM.getActiveWindow() or use the predefined mainWindow constant.';

// The layers of `local/code-layering`: each folder name maps to the layers it may import, besides its own.
const codeLayers = {
	'common': [],
	'node': ['common'],
	'browser': ['common'],
	'electron-browser': ['common', 'browser'],
	'electron-utility': ['common', 'node'],
	'electron-main': ['common', 'node', 'electron-utility'],
};

// Modules of VS Code's own prompt, plugin, and MCP services, which only the Local customization harness may use.
// Patterns match the import specifier, which names the compiled `.js` module.
// See "Service ownership" in src/sessions/src/AI_CUSTOMIZATIONS.md.
const localCustomizationServicePaths = [
	'src/workbench/src/contrib/chat/common/promptSyntax/service/{promptsService,promptsServiceImpl,agenticSkillsService,chatExtensionCustomizationsService,chatExtensionCustomizationsServiceImpl,disabledPromptFilesStorage}.js',
	'src/workbench/src/contrib/chat/common/plugins/{agentPluginEnablement,agentPluginRepositoryService,agentPluginService,agentPluginServiceImpl,fileBackedInstalledPluginsStore,pluginGitCommandService,pluginGitService,pluginInstallService,pluginMarketplaceService,workspacePluginSettingsService}.js',
	'src/workbench/src/contrib/chat/browser/{agentPluginRepositoryService,pluginGitCommandService,pluginInstallService}.js',
	'src/workbench/src/contrib/mcp/**/!(modelContextProtocol).js',
	'src/workbench/src/services/mcp/**',
].map(pattern => ({
	pattern,
	message: 'Only the Local customization harness may use VS Code\'s own prompt, plugin, and MCP services. Pass local data in through a neutral type in chat/common. See "Service ownership" in src/sessions/src/AI_CUSTOMIZATIONS.md.',
}));

const chatMustNotImportSessions = {
	'pattern': 'src/workbench/{src,tests}/contrib/sessions/**',
	'message': 'contrib/chat must not import from contrib/sessions: Sessions depends on chat, never the reverse. See https://github.com/microsoft/vscode/issues/346756'
};

const overrides: LintOverride[] = [
	...correctnessExceptions,
	// All files (JS and TS)
	{
		files: ['**/*'],
		rules: {
			'eqeqeq': 'warn',
			'prefer-const': ['warn', { destructuring: 'all' }],
			'eslint-js/no-buffer-constructor': 'warn',
			'no-case-declarations': 'warn',
			'no-duplicate-imports': 'warn',
			'no-new-wrappers': 'warn',
			'no-throw-literal': 'warn',
			'no-restricted-globals': ['warn', ...restrictedGlobals],
			'no-var': 'warn',
			'local/code-translation-remind': 'warn',
			'local/code-no-declare-const-enum': 'warn',
			'local/code-parameter-properties-must-have-explicit-accessibility': 'warn',
			'local/code-no-nls-in-standalone-editor': 'warn',
			'local/code-no-potentially-unsafe-disposables': 'warn',
			'local/code-no-dangerous-type-assertions': 'warn',
			'local/code-no-any-casts': 'warn',
			'local/code-no-standalone-editor': 'warn',
			'local/code-no-unexternalized-strings': 'warn',
			'local/code-must-use-super-dispose': 'warn',
			'local/code-declare-service-brand': 'warn',
			'local/code-no-reader-after-await': 'warn',
			'local/code-no-accessor-after-await': 'warn',
			'local/code-no-observable-get-in-reactive-context': 'warn',
			'local/code-no-localized-model-description': 'warn',
			'local/code-policy-localization-key-match': 'warn',
			'local/code-no-localization-template-literals': 'error',
			'local/code-no-icons-in-localized-strings': 'warn',
			'local/code-no-http-import': ['warn', { target: 'src/*/{src,tests}/**' }],
			'local/code-no-deep-import-of-internal': ['error', { '.*Internal': true, 'searchExtTypesInternal': false }],
			'local/code-no-private-agent-host-meta-import': 'error',
			'local/code-layering': ['warn', codeLayers],
			'header/header': [
				2,
				'block',
				[
					'---------------------------------------------------------------------------------------------',
					' *  Copyright (c) Microsoft Corporation. All rights reserved.',
					' *  Licensed under the MIT License. See License.txt in the project root for license information.',
					' *--------------------------------------------------------------------------------------------'
				]
			]
		},
	},
	{
		files: ['build/ci/**/*.ts', 'src/*/build/index.ts', 'src/web/build/package.ts', 'src/workbench/src/contrib/artcraft/**/*.ts'],
		rules: { 'header/header': [2, 'block', [' SPDX-License-Identifier: MIT ']] }
	},
	{
		files: [
			'src/workbench/{src,tests}/**/*.ts',
			'src/sessions/{src,tests}/**/*.ts',
		],
		rules: {
			'local/code-agent-host-uri-mapping': 'error',
		},
	},
	// Production filesystem operations must not block the event loop.
	{
		files: [
			'src/*/{src,tests}/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
			'src/extensions/**/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
		],
		excludeFiles: [
			// Bootstrap entry points and the AMD loader retain their startup I/O.
			'src/*',
			'src/core/src/bootstrap-*.ts',
			'src/desktop/src/*.ts',
			'src/server/src/*.ts',
			'src/core/src/amdX.ts',
			'src/desktop/src/electron-main/main.ts',
			// Core synchronous helpers and startup/shutdown infrastructure.
			'src/core/src/node/pfs.ts',
			'src/platform/src/environment/node/wait.ts',
			'src/server/src/node/remoteExtensionHostAgentServer.ts',
			'src/server/src/node/server.main.ts',
			'src/workbench/src/api/node/extHostCLIServer.ts',
			'src/workbench/src/api/node/extHostExtensionService.ts',
			'src/workbench/src/api/node/extHostStoragePaths.ts',
			'**/{test,tests}/**',
			'**/*.{test,spec,stest,integrationTest}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
			'src/extensions/vscode-test-resolver/**',
			'src/extensions/vscode-api-tests/**',
			// These isolated CLI/askpass processes do not share the application's event loop.
			'src/desktop/src/node/cli.ts',
			'src/server/src/node/server.cli.ts',
			'src/extensions/git/src/askpass-main.ts',
		],
		rules: {
			'local/code-no-sync-fs': 'error',
		},
	},
	// Enforce this rule in migrated areas only.
	{
		files: [
			'src/platform/src/agentHost/node/claude/**/*.ts',
			'src/workbench/src/api/browser/mainThreadMcp.ts',
			'src/workbench/src/api/common/extHostQuickOpen.ts',
		],
		rules: {
			'local/code-prefer-event-or-observable': 'error',
		},
	},
	// Disallow bracket notation for property names that can use dot notation.
	{
		files: [
			'**/*.{js,cjs,mjs,ts,tsx,mts,cts}',
		],
		rules: {
			'local/code-no-bracket-notation-for-identifiers': 'warn',
		},
	},
	// TS
	{
		files: [
			'**/*.{ts,tsx,mts,cts}',
		],
		rules: {
			'local/code-no-unused-expressions': [
				'warn',
				{
					'allowTernary': true
				}
			],
			'jsdoc-js/no-types': 'warn',
			'local/code-no-static-self-ref': 'warn',
			'local/code-class-name-pascal-case': 'warn'
		}
	},
	// Disallow 'in' operator except in type predicates
	{
		files: [
			'**/*.ts',
		],
		excludeFiles: [
			'build/lib/test/render.test.ts',
			'src/extensions/debug-auto-launch/src/extension.ts',
			'src/extensions/github-authentication/src/node/fetch.ts',
			'src/core/src/browser/canIUse.ts',
			'src/core/src/browser/dom.ts',
			'src/core/src/common/desktopEnvironmentInfo.ts',
			'src/core/src/common/observableInternal/logging/consoleObservableLogger.ts',
			'src/core/tests/common/snapshot.ts',
			'src/editor/src/contrib/dropOrPasteInto/browser/copyPasteContribution.ts',
			'src/editor/src/contrib/dropOrPasteInto/browser/copyPasteController.ts',
			'src/platform/src/accessibilitySignal/browser/accessibilitySignalService.ts',
			'src/platform/src/contextkey/browser/contextKeyService.ts',
			'src/platform/tests/contextkey/common/scanner.test.ts',
			'src/platform/src/hover/browser/hoverService.ts',
			'src/platform/src/mcp/common/mcpManagementCli.ts',
			'src/workbench/src/api/browser/mainThreadDebugService.ts',
			'src/workbench/src/api/browser/mainThreadTesting.ts',
			'src/workbench/src/api/common/extHost.api.impl.ts',
			'src/workbench/src/api/common/extHostChatAgents2.ts',
			'src/workbench/src/api/common/extHostChatSessions.ts',
			'src/workbench/src/api/common/extHostDebugService.ts',
			'src/workbench/src/api/common/extHostNotebookKernels.ts',
			'src/workbench/src/api/common/extHostTypeConverters.ts',
			'src/workbench/src/api/node/proxyResolver.ts',
			'src/workbench/tests/api/common/extHostTypeConverters.test.ts',
			'src/workbench/tests/api/common/testRPCProtocol.ts',
			'src/workbench/src/contrib/accessibility/browser/accessibleView.ts',
			'src/workbench/src/contrib/chat/browser/widget/chatContentParts/chatAttachmentsContentPart.ts',
			'src/workbench/src/contrib/chat/browser/widget/chatContentParts/chatConfirmationWidget.ts',
			'src/workbench/src/contrib/chat/browser/widget/chatContentParts/chatElicitationContentPart.ts',
			'src/workbench/src/contrib/chat/browser/widget/chatContentParts/chatReferencesContentPart.ts',
			'src/workbench/src/contrib/chat/browser/widget/chatContentParts/chatInlineAnchorWidget.ts',
			'src/workbench/src/contrib/chat/browser/accessibility/chatResponseAccessibleView.ts',
			'src/workbench/src/contrib/chat/common/model/chatModel.ts',
			'src/workbench/tests/contrib/chat/common/promptSyntax/testUtils/mockFilesystem.test.ts',
			'src/workbench/tests/contrib/chat/common/promptSyntax/testUtils/mockFilesystem.ts',
			'src/workbench/tests/contrib/chat/common/tools/builtinTools/manageTodoListTool.test.ts',
			'src/workbench/src/contrib/debug/browser/watchExpressionsView.ts',
			'src/workbench/src/contrib/editSessions/browser/editSessionsStorageService.ts',
			'src/workbench/src/contrib/editTelemetry/browser/helpers/documentWithAnnotatedEdits.ts',
			'src/workbench/src/contrib/issue/browser/issueQuickAccess.ts',
			'src/workbench/src/contrib/mcp/browser/mcpElicitationService.ts',
			'src/workbench/src/contrib/mcp/common/mcpLanguageModelToolContribution.ts',
			'src/workbench/src/contrib/mcp/common/mcpResourceFilesystem.ts',
			'src/workbench/src/contrib/mcp/common/mcpSamplingLog.ts',
			'src/workbench/tests/contrib/mcp/common/mcpRegistryTypes.ts',
			'src/workbench/tests/contrib/mcp/common/mcpServerRequestHandler.test.ts',
			'src/workbench/src/contrib/notebook/browser/controller/cellOutputActions.ts',
			'src/workbench/src/contrib/notebook/browser/controller/chat/notebook.chat.contribution.ts',
			'src/workbench/src/contrib/notebook/browser/viewParts/notebookKernelView.ts',
			'src/workbench/src/contrib/preferences/browser/settingsTree.ts',
			'src/workbench/src/contrib/remoteTunnel/electron-browser/remoteTunnel.contribution.ts',
			'src/workbench/src/contrib/testing/browser/testExplorerActions.ts',
			'src/workbench/src/contrib/testing/browser/testingOutputPeek.ts',
			'src/workbench/src/contrib/testing/browser/testResultsView/testResultsTree.ts',
			'src/workbench/src/contrib/testing/common/testCoverageService.ts',
			'src/workbench/tests/contrib/testing/browser/testObjectTree.ts',
			'src/workbench/src/contrib/welcomeGettingStarted/browser/gettingStarted.contribution.ts',
			'src/workbench/src/services/keybinding/common/keybindingIO.ts',
			'src/workbench/src/services/remote/common/tunnelModel.ts',
			'src/workbench/tests/browser/workbenchTestServices.ts',
			'src/platform/src/agentHost/common/state/protocol/**',
			'test/automation/src/playwrightDriver.ts',
			'build/lint/**/*',
		],
		rules: {
			'local/code-no-in-operator': 'warn',
		}
	},
	// Guard the agent host protocol `_meta` bag: no untyped field access or casts.
	{
		files: [
			'src/platform/src/agentHost/**/*.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/**/*.ts',
			'src/workbench/src/services/agentHost/**/*.ts',
			'src/workbench/src/contrib/sessions/**/*.ts',
			'src/workbench/src/contrib/sessionChanges/**/*.ts',
			'src/workbench/src/services/sessions/**/*.ts',
			'src/workbench/src/browser/parts/sessions/**/*.ts',
			'src/sessions/{src,tests}/**/*.ts',
		],
		excludeFiles: [
			// Tests assert on the raw `_meta` wire shape on purpose (verifying
			// producers); routing them through readers would weaken them.
			'**/{test,tests}/**',
			'**/*.test.ts',
			'**/*.integrationTest.ts',
			// This directory is the validation boundary for typed metadata
			// readers. Callers elsewhere must consume those readers.
			'src/platform/src/agentHost/common/meta/**',
		],
		rules: {
			'local/code-no-untyped-meta-access': 'warn',
		}
	},
	// Strict no explicit `any`
	{
		files: [
			// Extensions
			'src/extensions/git/src/**/*.ts',
			'src/extensions/git-base/src/**/*.ts',
			'src/extensions/github/src/**/*.ts',
			// vscode
			'src/*/{src,tests}/**/*.ts',
		],
		excludeFiles: explicitAnyExclusions,
		rules: { '@typescript-eslint/no-explicit-any': 'warn' },
	},
	// Tests
	{
		files: [
			'**/*.test.ts'
		],
		rules: {
			'local/code-no-dangerous-type-assertions': 'off',
			'local/code-must-use-super-dispose': 'off',
			'local/code-no-test-only': 'error',
			'local/code-no-test-async-suite': 'warn',
			'local/code-no-nested-test': 'error',
			'local/code-must-use-result': [
				'warn',
				[
					{
						'message': 'Expression must be awaited',
						'functions': [
							'assertSnapshot',
							'assertHeap'
						]
					}
				]
			]
		}
	},
	// vscode tests specific rules
	{
		files: [
			'src/*/tests/**/*.test.ts'
		],
		rules: {
			'local/code-ensure-no-disposables-leak-in-test': 'warn',
			'local/code-run-with-faked-timers-whole-test': 'warn',
			'local/code-no-timeout-polling-loop': [
				'warn',
				{
					// Files should (only) be removed from the list once they no longer poll
					'exclude': [
						'src/sessions/tests/contrib/layout/browser/chatLayoutOwnership.test.ts',
						'src/sessions/tests/contrib/layout/browser/desktopLayoutController.test.ts',
					]
				}
			]
		}
	},
	// git extension - ban non-type imports from git.d.ts (use git.constants for runtime values)
	{
		files: [
			'src/extensions/git/src/**/*.ts',
		],
		rules: {
			'no-restricted-imports': 'off',
			'ts-eslint-js/no-restricted-imports': [
				'warn',
				{
					'patterns': [
						{
							'group': ['*/api/git'],
							'allowTypeImports': true,
							'message': 'Use \'import type\' for types from git.d.ts and import runtime const enum values from git.constants instead'
						},
					]
				}
			]
		}
	},
	// vscode API
	{
		files: [
			'**/vscode.d.ts',
			'**/vscode.proposed.*.d.ts'
		],
		rules: {
			'eslint-js/no-restricted-syntax': [
				'warn',
				{
					'selector': `TSArrayType > TSUnionType`,
					'message': 'Use Array<...> for arrays of union types.'
				},
			],
			'local/vscode-dts-create-func': 'warn',
			'local/vscode-dts-literal-or-types': 'warn',
			'local/vscode-dts-string-type-literals': 'warn',
			'local/vscode-dts-interface-naming': 'warn',
			'local/vscode-dts-cancellation': 'warn',
			'local/vscode-dts-use-export': 'warn',
			'local/vscode-dts-use-thenable': 'warn',
			'local/vscode-dts-vscode-in-comments': 'warn',
			'local/vscode-dts-provider-naming': [
				'warn',
				{
					'allowed': [
						'FileSystemProvider',
						'TreeDataProvider',
						'TestProvider',
						'CustomEditorProvider',
						'CustomReadonlyEditorProvider',
						'TerminalLinkProvider',
						'AuthenticationProvider',
						'NotebookContentProvider'
					]
				}
			],
			'local/vscode-dts-event-naming': [
				'warn',
				{
					'allowed': [
						'onCancellationRequested',
						'event'
					],
					'verbs': [
						'accept',
						'archive',
						'change',
						'close',
						'collapse',
						'create',
						'delete',
						'lock',
						'resume',
						'shutdown',
						'suspend',
						'unlock',
						'discover',
						'dispose',
						'drop',
						'edit',
						'end',
						'execute',
						'expand',
						'grant',
						'hide',
						'invalidate',
						'open',
						'override',
						'perform',
						'receive',
						'register',
						'remove',
						'rename',
						'reveal',
						'save',
						'send',
						'start',
						'terminate',
						'trigger',
						'unregister',
						'write',
						'commit'
					]
				}
			]
		}
	},
	// vscode.d.ts
	{
		files: [
			'**/vscode.d.ts'
		],
		rules: {
			'jsdoc-js/tag-lines': 'off',
			'jsdoc-js/valid-types': 'off',
			'jsdoc-js/check-tag-names': 'warn',
			'jsdoc-js/require-returns': 'warn',
			'jsdoc-js/no-multi-asterisks': [
				'warn',
				{
					'allowWhitespace': true
				}
			],
			'jsdoc-js/require-jsdoc': [
				'warn',
				{
					'enableFixer': false,
					'contexts': [
						'TSInterfaceDeclaration',
						'TSPropertySignature',
						'TSMethodSignature',
						'TSDeclareFunction',
						'ClassDeclaration',
						'MethodDefinition',
						'PropertyDeclaration',
						'TSEnumDeclaration',
						'TSEnumMember',
						'ExportNamedDeclaration'
					]
				}
			],
			'jsdoc-js/check-param-names': [
				'warn',
				{
					'enableFixer': false,
					'checkDestructured': false
				}
			],
		}
	},
	// common/browser layer
	{
		files: [
			'src/web/src/**/*.ts',
			'src/*/{src,tests}/**/{common,browser}/**/*.ts'
		],
		rules: {
			'local/code-amd-node-module': 'warn'
		}
	},
	// node/electron layer
	{
		files: [
			'src/core/src/bootstrap-*.ts',
			'src/desktop/src/*.ts',
			'src/server/src/*.ts',
			'src/*/{src,tests}/**/{node,electron-main,electron-utility}/**/*.ts'
		],
		rules: {
			'no-restricted-globals': [
				'warn',
				...restrictedGlobals,
				// Below are globals that are unsupported in ESM
				'__dirname',
				'__filename',
				'require'
			]
		}
	},
	// electron-main layer: prevent static imports of heavy node_modules
	// that would be synchronously loaded on startup
	{
		files: [
			'src/desktop/src/electron-main/**/*.ts',
			'src/desktop/src/node/**/*.ts',
			'src/platform/src/*/electron-main/**/*.ts',
			'src/platform/src/*/node/**/*.ts',
		],
		rules: {
			'local/code-no-static-node-module-import': [
				'error',
				// Files that run in separate processes, not on the electron-main startup path
				'src/platform/src/files/node/watcher/**/*.ts',
				'src/platform/src/terminal/node/**/*.ts',
				// Files that use small, safe modules
				'src/platform/src/environment/node/argv.ts',
			]
		}
	},
	// browser/electron-browser layer
	{
		files: [
			'src/web/src/**/*.ts',
			'src/*/{src,tests}/**/{browser,electron-browser}/**/*.ts'
		],
		rules: {
			'local/code-no-global-document-listener': 'warn',
			'eslint-js/no-restricted-syntax': [
				'warn',
				{
					'selector': `NewExpression[callee.object.name='Intl']`,
					'message': 'Use safeIntl helper instead for safe and lazy use of potentially expensive Intl methods.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name='MouseEvent']`,
					'message': 'Use DOM.isMouseEvent() to support multi-window scenarios.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name=/^HTML\\w+/]`,
					'message': 'Use DOM.isHTMLElement() and related methods to support multi-window scenarios.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name=/^SVG\\w+/]`,
					'message': 'Use DOM.isSVGElement() and related methods to support multi-window scenarios.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name='KeyboardEvent']`,
					'message': 'Use DOM.isKeyboardEvent() to support multi-window scenarios.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name='PointerEvent']`,
					'message': 'Use DOM.isPointerEvent() to support multi-window scenarios.'
				},
				{
					'selector': `BinaryExpression[operator='instanceof'][right.name='DragEvent']`,
					'message': 'Use DOM.isDragEvent() to support multi-window scenarios.'
				},
				...[
					'activeElement', 'contains', 'styleSheets', 'fullscreenElement', 'body',
					'addEventListener', 'removeEventListener', 'hasFocus', 'head', 'exitFullscreen',
					'getElementById', 'getElementsByClassName', 'getElementsByName', 'getElementsByTagName', 'getElementsByTagNameNS',
					'getSelection', 'open', 'close', 'documentElement', 'visibilityState',
					'querySelector', 'querySelectorAll', 'elementFromPoint', 'elementsFromPoint', 'onkeydown',
					'onkeyup', 'onmousedown', 'onmouseup', 'execCommand',
				].map(name => ({
					selector: `MemberExpression[object.name='document'][property.name='${name}']`,
					message: `Use <targetWindow>.document.${name} ${windowHint}`,
				})),
				...[
					'querySelector', 'querySelectorAll', 'getElementById', 'getElementsByClassName', 'getElementsByTagName',
					'getElementsByName', 'getElementsByTagNameNS',
				].map(name => ({
					selector: `CallExpression[callee.property.name='${name}']`,
					message: `${name} should not be used as relying on selectors is very fragile. Use dom.ts h() to build your elements and access them directly.`,
				})),
			],
			'no-restricted-globals': [
				'warn',
				...restrictedGlobals,
				...[
					'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback',
					'cancelIdleCallback', 'window', 'addEventListener', 'removeEventListener', 'getComputedStyle',
					'focus', 'blur', 'close', 'dispatchEvent', 'getSelection',
					'matchMedia', 'open', 'parent', 'postMessage', 'devicePixelRatio',
					'frames', 'frameElement', 'innerHeight', 'innerWidth', 'outerHeight',
					'outerWidth', 'opener', 'origin', 'screen', 'screenLeft',
					'screenTop', 'screenX', 'screenY', 'scrollX', 'scrollY',
					'top', 'visualViewport',
				].map(name => ({
					name,
					message: `Use <targetWindow>${name === 'window' ? '' : '.' + name} ${windowHint}`,
				})),
			]
		}
	},
	// electron-utility layer
	{
		files: [
			'src/*/{src,tests}/**/electron-utility/**/*.ts'
		],
		rules: {
			'no-restricted-imports': [
				'warn',
				{
					'paths': [
						{
							'name': 'electron',
							'allowImportNames': [
								'net',
								'system-preferences',
							],
							'message': 'Only net and system-preferences are allowed to be imported from electron'
						}
					]
				}
			]
		}
	},
	...importPatterns,
	{
		files: ['src/*/{src,tests}/**/*.ts'],
		rules: {
			'local/code-no-telemetry-common-property': 'warn',
			// Keep class fields compatible with build/config/tsconfig.defineClassFields.json.
			'local/code-no-parameter-property-before-init': 'warn',
			'local/code-no-legacy-notification-parsing': ['error', {
				allowedFiles: [
					'src/workbench/src/api/browser/mainThreadMessageService.ts',
					'src/workbench/src/api/browser/mainThreadProgress.ts',
					'src/platform/tests/notification/common/notificationMessage.test.ts',
					'src/workbench/tests/common/notifications.test.ts',
					'src/workbench/tests/browser/notificationsList.test.ts',
					'src/workbench/tests/services/progress/browser/progressService.test.ts',
				],
			}],
		},
	},
	{
		// Keep the Agents window independent of Copilot's internal session model.
		// See src/sessions/src/SESSIONS.md.
		files: [
			'src/sessions/{src,tests}/**/*.ts',
			'src/workbench/src/contrib/sessions/**/*.ts',
			'src/workbench/src/contrib/sessionChanges/**/*.ts',
			'src/workbench/src/services/sessions/**/*.ts',
			'src/workbench/src/browser/parts/sessions/**/*.ts'
		],
		rules: {
			'no-restricted-imports': [
				'warn',
				{
					'patterns': [
						{
							'group': ['dompurify*'],
							'message': 'Use domSanitize instead of dompurify directly'
						},
						{
							'group': ['**/agentSessions/agentSessionsService', '**/agentSessions/agentSessionsService.js'],
							'message': 'IAgentSessionsService is provider-internal to Copilot. The Agents window must stay provider-agnostic. See src/sessions/src/SESSIONS.md.'
						}
					]
				}
			]
		}
	},
	{
		// Sessions depends on chat, never the reverse: contrib/chat must not import contrib/sessions.
		files: [
			'src/workbench/{src,tests}/contrib/chat/**/*.ts'
		],
		excludeFiles: [
			// Existing violations; remove entries as they are fixed (https://github.com/microsoft/vscode/issues/346756)
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.ts',
			'src/workbench/src/contrib/chat/browser/chatTipCatalog.ts',
			'src/workbench/tests/contrib/chat/browser/chatTipService.test.ts',
			'src/workbench/tests/contrib/chat/browser/widget/chatContentParts/chatToolAuthenticationSubPart.test.ts'
		],
		rules: {
			'local/code-no-restricted-path-imports': [
				'error',
				{
					'paths': [chatMustNotImportSessions]
				}
			]
		}
	},
	{
		// Agent Host harnesses forward customization operations to their host, the same way for local and remote hosts.
		// This block replaces the options above for these files, so it repeats the contrib/sessions restriction.
		files: [
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/**/*.ts',
			'src/workbench/src/contrib/chat/browser/remoteAgentHost/**/*.ts'
		],
		excludeFiles: [
			// Existing violations; remove entries as they are fixed
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentCustomizationItemProvider.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostClientCustomizationsService.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerMigrationProvider.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerSupport.ts',
			'src/workbench/src/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerSupportScope.ts'
		],
		rules: {
			'local/code-no-restricted-path-imports': [
				'error',
				{
					'paths': [chatMustNotImportSessions, ...localCustomizationServicePaths]
				}
			]
		}
	},
	{
		// The harness contracts are shared by every harness, so they depend on no harness implementation.
		files: [
			'src/workbench/src/contrib/chat/common/customizationHarness/**/*.ts'
		],
		rules: {
			'local/code-no-restricted-path-imports': [
				'error',
				{
					'paths': [
						chatMustNotImportSessions,
						...localCustomizationServicePaths,
						{
							'pattern': 'src/platform/src/agentHost/**',
							'message': 'The customization harness contracts are shared by every harness and must not depend on the Agent Host. See "Service ownership" in src/sessions/src/AI_CUSTOMIZATIONS.md.'
						}
					]
				}
			]
		}
	},
	{
		files: [
			'src/workbench/src/contrib/notebook/browser/view/renderers/*.ts'
		],
		rules: {
			'local/code-no-runtime-import': [
				'error',
				{
					'src/workbench/src/contrib/notebook/browser/view/renderers/webviewPreloads.ts': [
						'**/*'
					]
				}
			],
			'local/code-limited-top-functions': [
				'error',
				{
					'src/workbench/src/contrib/notebook/browser/view/renderers/webviewPreloads.ts': [
						'webviewPreloads',
						'preloadsScriptStr'
					]
				}
			]
		}
	},
	// Terminal
	{
		files: [
			'src/workbench/{src,tests}/contrib/terminal/**/*.ts',
			'src/workbench/{src,tests}/contrib/terminalContrib/**/*.ts',
		],
		rules: {
			'ts-eslint-js/naming-convention': [
				'warn',
				// variableLike
				{ 'selector': 'variable', 'format': ['camelCase', 'UPPER_CASE', 'PascalCase'] },
				{ 'selector': 'variable', 'filter': '^I.+Service$', 'format': ['PascalCase'], 'prefix': ['I'] },
				// memberLike
				{ 'selector': 'memberLike', 'modifiers': ['private'], 'format': ['camelCase'], 'leadingUnderscore': 'require' },
				{ 'selector': 'memberLike', 'modifiers': ['protected'], 'format': ['camelCase'], 'leadingUnderscore': 'require' },
				{ 'selector': 'enumMember', 'format': ['PascalCase'] },
				// memberLike - Allow enum-like objects to use UPPER_CASE
				{ 'selector': 'method', 'modifiers': ['public'], 'format': ['camelCase', 'UPPER_CASE'] },
				// typeLike
				{ 'selector': 'typeLike', 'format': ['PascalCase'] },
				{ 'selector': 'interface', 'format': ['PascalCase'] }
			],
			// Covered by the `typeLike` naming convention above
			'local/code-class-name-pascal-case': 'off',
		}
	},
	// Ban dynamic require() and import() calls in extensions to ensure tree-shaking works
	{
		files: [
			'src/extensions/**/*.{ts,tsx}',
		],
		excludeFiles: [
			'src/extensions/**/*.test.ts',
		],
		rules: {
			'eslint-js/no-restricted-syntax': [
				'warn',
				{
					'selector': `CallExpression[callee.name='require'][arguments.0.type!='Literal']`,
					'message': 'Use static imports instead of dynamic require() calls to enable tree-shaking.'
				},
				{
					'selector': `ImportExpression[source.type!='Literal']`,
					'message': 'Use static imports instead of dynamic import() calls to enable tree-shaking.'
				},
			],
		}
	},
	// markdown-language-features
	{
		files: [
			'src/extensions/markdown-language-features/**/*.ts',
		],
		rules: {
			'eslint-js/no-restricted-syntax': [
				'warn',
				{
					selector: ':matches(PropertyDefinition, TSParameterProperty, MethodDefinition[key.name!="constructor"])[accessibility="private"]',
					message: 'Use #private instead',
				},
			],
		}
	},
	// Additional extension strictness rules
	{
		files: [
			'src/extensions/markdown-language-features/src/**/*.ts',
			'src/extensions/markdown-language-features/notebook/**/*.ts',
			'src/extensions/markdown-language-features/preview-src/**/*.ts',
			'src/extensions/mermaid-markdown-features/preview-src/chat/**/*.ts',
			'src/extensions/mermaid-markdown-features/src/**/*.ts',
			'src/extensions/pdf-preview/**/*.ts',
			'src/extensions/simple-browser/**/*.ts',
			'src/extensions/typescript-language-features/**/*.ts',
		],
		// These rules need type information (see build/lint/config/typeAware.ts).
		rules: {
			'@typescript-eslint/prefer-optional-chain': 'warn',
			'@typescript-eslint/prefer-readonly': 'warn',
			'@typescript-eslint/consistent-generic-constructors': ['warn', 'constructor'],
		}
	},
	// Allow querySelector/querySelectorAll in test files - it's acceptable for test assertions
	{
		files: [
			'src/*/tests/**/*.ts',
			'src/extensions/**/test/**/*.ts',
		],
		rules: {
			'eslint-js/no-restricted-syntax': [
				'warn',
				// Keep the Intl helper restriction even in tests
				{
					'selector': `NewExpression[callee.object.name='Intl']`,
					'message': 'Use safeIntl helper instead for safe and lazy use of potentially expensive Intl methods.'
				},
				{
					'selector': 'TSAsExpression[typeAnnotation.type="TSTypeReference"][typeAnnotation.typeName.type="TSQualifiedName"][typeAnnotation.typeName.left.type="Identifier"][typeAnnotation.typeName.left.name="sinon"][typeAnnotation.typeName.right.name="SinonStub"]',
					'message': `Avoid casting with 'as sinon.SinonStub'. Prefer typed stubs from 'sinon.stub(...)' or capture the stub in a typed variable.`
				},
			],
		}
	},
];

export default {
	options: { reportUnusedDisableDirectives: 'warn' },
	ignorePatterns: lintExcludedSources,
	jsPlugins: [
		{ name: 'eslint-js', specifier: './build/lint/compat/eslintJs.ts' },
		{ name: 'header', specifier: './build/lint/compat/header.ts' },
		{ name: 'jsdoc-js', specifier: './build/lint/compat/jsdoc.ts' },
		{ name: 'local', specifier: './build/lint/index.ts' },
		{ name: 'ts-eslint-js', specifier: './build/lint/compat/typescriptEslintJs.ts' },
	],
	overrides,
} satisfies LintConfig;
