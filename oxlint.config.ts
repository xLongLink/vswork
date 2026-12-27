/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { defineConfig, type OxlintOverride } from 'oxlint';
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
// See "Service ownership" in src/vs/sessions/AI_CUSTOMIZATIONS.md.
const localCustomizationServicePaths = [
	'src/vs/workbench/contrib/chat/common/promptSyntax/service/{promptsService,promptsServiceImpl,agenticSkillsService,chatExtensionCustomizationsService,chatExtensionCustomizationsServiceImpl,disabledPromptFilesStorage}.js',
	'src/vs/workbench/contrib/chat/common/plugins/{agentPluginEnablement,agentPluginRepositoryService,agentPluginService,agentPluginServiceImpl,fileBackedInstalledPluginsStore,pluginGitCommandService,pluginGitService,pluginInstallService,pluginMarketplaceService,workspacePluginSettingsService}.js',
	'src/vs/workbench/contrib/chat/browser/{agentPluginRepositoryService,pluginGitCommandService,pluginInstallService}.js',
	'src/vs/workbench/contrib/mcp/**/!(modelContextProtocol).js',
	'src/vs/workbench/services/mcp/**',
].map(pattern => ({
	pattern,
	message: 'Only the Local customization harness may use VS Code\'s own prompt, plugin, and MCP services. Pass local data in through a neutral type in chat/common. See "Service ownership" in src/vs/sessions/AI_CUSTOMIZATIONS.md.',
}));

const chatMustNotImportSessions = {
	'pattern': 'src/vs/workbench/contrib/sessions/**',
	'message': 'contrib/chat must not import from contrib/sessions: Sessions depends on chat, never the reverse. See https://github.com/microsoft/vscode/issues/346756'
};

const overrides: OxlintOverride[] = [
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
			'local/code-no-http-import': ['warn', { target: 'src/vs/**' }],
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
		files: ['build/ci/**/*.ts', 'src/vs/workbench/contrib/artcraft/**/*.ts'],
		rules: { 'header/header': [2, 'block', [' SPDX-License-Identifier: MIT ']] }
	},
	{
		files: [
			'src/vs/workbench/**/*.ts',
			'src/vs/sessions/**/*.ts',
		],
		rules: {
			'local/code-agent-host-uri-mapping': 'error',
		},
	},
	// Production filesystem operations must not block the event loop.
	{
		files: [
			'src/vs/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
			'src/extensions/**/src/**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts}',
		],
		excludeFiles: [
			// Bootstrap entry points and the AMD loader retain their startup I/O.
			'src/*',
			'src/vs/amdX.ts',
			'src/vs/code/electron-main/main.ts',
			// Core synchronous helpers and startup/shutdown infrastructure.
			'src/vs/base/node/pfs.ts',
			'src/vs/platform/environment/node/wait.ts',
			'src/vs/server/node/remoteExtensionHostAgentServer.ts',
			'src/vs/server/node/server.main.ts',
			'src/vs/workbench/api/node/extHostCLIServer.ts',
			'src/vs/workbench/api/node/extHostExtensionService.ts',
			'src/vs/workbench/api/node/extHostStoragePaths.ts',
			'**/test/**',
			'**/*.{test,spec,stest,integrationTest}.{ts,tsx,js,jsx,mts,cts,mjs,cjs}',
			'src/extensions/vscode-test-resolver/**',
			'src/extensions/vscode-api-tests/**',
			// These isolated CLI/askpass processes do not share the application's event loop.
			'src/vs/code/node/cli.ts',
			'src/vs/server/node/server.cli.ts',
			'src/extensions/git/src/askpass-main.ts',
		],
		rules: {
			'local/code-no-sync-fs': 'error',
		},
	},
	// Enforce this rule in migrated areas only.
	{
		files: [
			'src/vs/platform/agentHost/node/claude/**/*.ts',
			'src/vs/workbench/api/browser/mainThreadMcp.ts',
			'src/vs/workbench/api/common/extHostQuickOpen.ts',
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
			'src/vs/base/browser/canIUse.ts',
			'src/vs/base/browser/dom.ts',
			'src/vs/base/common/desktopEnvironmentInfo.ts',
			'src/vs/base/common/observableInternal/logging/consoleObservableLogger.ts',
			'src/vs/base/test/common/snapshot.ts',
			'src/vs/editor/contrib/dropOrPasteInto/browser/copyPasteContribution.ts',
			'src/vs/editor/contrib/dropOrPasteInto/browser/copyPasteController.ts',
			'src/vs/platform/accessibilitySignal/browser/accessibilitySignalService.ts',
			'src/vs/platform/contextkey/browser/contextKeyService.ts',
			'src/vs/platform/contextkey/test/common/scanner.test.ts',
			'src/vs/platform/hover/browser/hoverService.ts',
			'src/vs/platform/mcp/common/mcpManagementCli.ts',
			'src/vs/workbench/api/browser/mainThreadDebugService.ts',
			'src/vs/workbench/api/browser/mainThreadTesting.ts',
			'src/vs/workbench/api/common/extHost.api.impl.ts',
			'src/vs/workbench/api/common/extHostChatAgents2.ts',
			'src/vs/workbench/api/common/extHostChatSessions.ts',
			'src/vs/workbench/api/common/extHostDebugService.ts',
			'src/vs/workbench/api/common/extHostNotebookKernels.ts',
			'src/vs/workbench/api/common/extHostTypeConverters.ts',
			'src/vs/workbench/api/node/proxyResolver.ts',
			'src/vs/workbench/api/test/common/extHostTypeConverters.test.ts',
			'src/vs/workbench/api/test/common/testRPCProtocol.ts',
			'src/vs/workbench/contrib/accessibility/browser/accessibleView.ts',
			'src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatAttachmentsContentPart.ts',
			'src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatConfirmationWidget.ts',
			'src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatElicitationContentPart.ts',
			'src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatReferencesContentPart.ts',
			'src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatInlineAnchorWidget.ts',
			'src/vs/workbench/contrib/chat/browser/accessibility/chatResponseAccessibleView.ts',
			'src/vs/workbench/contrib/chat/common/model/chatModel.ts',
			'src/vs/workbench/contrib/chat/test/common/promptSyntax/testUtils/mockFilesystem.test.ts',
			'src/vs/workbench/contrib/chat/test/common/promptSyntax/testUtils/mockFilesystem.ts',
			'src/vs/workbench/contrib/chat/test/common/tools/builtinTools/manageTodoListTool.test.ts',
			'src/vs/workbench/contrib/debug/browser/watchExpressionsView.ts',
			'src/vs/workbench/contrib/editSessions/browser/editSessionsStorageService.ts',
			'src/vs/workbench/contrib/editTelemetry/browser/helpers/documentWithAnnotatedEdits.ts',
			'src/vs/workbench/contrib/issue/browser/issueQuickAccess.ts',
			'src/vs/workbench/contrib/mcp/browser/mcpElicitationService.ts',
			'src/vs/workbench/contrib/mcp/common/mcpLanguageModelToolContribution.ts',
			'src/vs/workbench/contrib/mcp/common/mcpResourceFilesystem.ts',
			'src/vs/workbench/contrib/mcp/common/mcpSamplingLog.ts',
			'src/vs/workbench/contrib/mcp/test/common/mcpRegistryTypes.ts',
			'src/vs/workbench/contrib/mcp/test/common/mcpServerRequestHandler.test.ts',
			'src/vs/workbench/contrib/notebook/browser/controller/cellOutputActions.ts',
			'src/vs/workbench/contrib/notebook/browser/controller/chat/notebook.chat.contribution.ts',
			'src/vs/workbench/contrib/notebook/browser/viewParts/notebookKernelView.ts',
			'src/vs/workbench/contrib/preferences/browser/settingsTree.ts',
			'src/vs/workbench/contrib/remoteTunnel/electron-browser/remoteTunnel.contribution.ts',
			'src/vs/workbench/contrib/testing/browser/testExplorerActions.ts',
			'src/vs/workbench/contrib/testing/browser/testingOutputPeek.ts',
			'src/vs/workbench/contrib/testing/browser/testResultsView/testResultsTree.ts',
			'src/vs/workbench/contrib/testing/common/testCoverageService.ts',
			'src/vs/workbench/contrib/testing/test/browser/testObjectTree.ts',
			'src/vs/workbench/contrib/welcomeGettingStarted/browser/gettingStarted.contribution.ts',
			'src/vs/workbench/services/keybinding/common/keybindingIO.ts',
			'src/vs/workbench/services/remote/common/tunnelModel.ts',
			'src/vs/workbench/test/browser/workbenchTestServices.ts',
			'src/vs/platform/agentHost/common/state/protocol/**',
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
			'src/vs/platform/agentHost/**/*.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/**/*.ts',
			'src/vs/workbench/services/agentHost/**/*.ts',
			'src/vs/workbench/contrib/sessions/**/*.ts',
			'src/vs/workbench/contrib/sessionChanges/**/*.ts',
			'src/vs/workbench/services/sessions/**/*.ts',
			'src/vs/workbench/browser/parts/sessions/**/*.ts',
			'src/vs/sessions/**/*.ts',
		],
		excludeFiles: [
			// Tests assert on the raw `_meta` wire shape on purpose (verifying
			// producers); routing them through readers would weaken them.
			'**/test/**',
			'**/*.test.ts',
			'**/*.integrationTest.ts',
			// This directory is the validation boundary for typed metadata
			// readers. Callers elsewhere must consume those readers.
			'src/vs/platform/agentHost/common/meta/**',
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
			'src/vs/**/*.ts',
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
			'src/vs/**/*.test.ts'
		],
		rules: {
			'local/code-ensure-no-disposables-leak-in-test': 'warn',
			'local/code-run-with-faked-timers-whole-test': 'warn',
			'local/code-no-timeout-polling-loop': [
				'warn',
				{
					// Files should (only) be removed from the list once they no longer poll
					'exclude': [
						'src/vs/sessions/contrib/layout/test/browser/chatLayoutOwnership.test.ts',
						'src/vs/sessions/contrib/layout/test/browser/desktopLayoutController.test.ts',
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
			'src/vs/**/{common,browser}/**/*.ts'
		],
		rules: {
			'local/code-amd-node-module': 'warn'
		}
	},
	// node/electron layer
	{
		files: [
			'src/*.ts',
			'src/vs/**/{node,electron-main,electron-utility}/**/*.ts'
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
			'src/vs/code/electron-main/**/*.ts',
			'src/vs/code/node/**/*.ts',
			'src/vs/platform/*/electron-main/**/*.ts',
			'src/vs/platform/*/node/**/*.ts',
		],
		rules: {
			'local/code-no-static-node-module-import': [
				'error',
				// Files that run in separate processes, not on the electron-main startup path
				'src/vs/platform/files/node/watcher/**/*.ts',
				'src/vs/platform/terminal/node/**/*.ts',
				// Files that use small, safe modules
				'src/vs/platform/environment/node/argv.ts',
			]
		}
	},
	// browser/electron-browser layer
	{
		files: [
			'src/vs/**/{browser,electron-browser}/**/*.ts'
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
			'src/vs/**/electron-utility/**/*.ts'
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
		files: ['src/vs/**/*.ts'],
		rules: {
			'local/code-no-telemetry-common-property': 'warn',
			// Keep class fields compatible with src/tsconfig.defineClassFields.json.
			'local/code-no-parameter-property-before-init': 'warn',
			'local/code-no-legacy-notification-parsing': ['error', {
				allowedFiles: [
					'src/vs/workbench/api/browser/mainThreadMessageService.ts',
					'src/vs/workbench/api/browser/mainThreadProgress.ts',
					'src/vs/platform/notification/test/common/notificationMessage.test.ts',
					'src/vs/workbench/test/common/notifications.test.ts',
					'src/vs/workbench/test/browser/notificationsList.test.ts',
					'src/vs/workbench/services/progress/test/browser/progressService.test.ts',
				],
			}],
		},
	},
	{
		// Keep the Agents window independent of Copilot's internal session model.
		// See src/vs/sessions/SESSIONS.md.
		files: [
			'src/vs/sessions/**/*.ts',
			'src/vs/workbench/contrib/sessions/**/*.ts',
			'src/vs/workbench/contrib/sessionChanges/**/*.ts',
			'src/vs/workbench/services/sessions/**/*.ts',
			'src/vs/workbench/browser/parts/sessions/**/*.ts'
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
							'message': 'IAgentSessionsService is provider-internal to Copilot. The Agents window must stay provider-agnostic. See src/vs/sessions/SESSIONS.md.'
						}
					]
				}
			]
		}
	},
	{
		// Sessions depends on chat, never the reverse: contrib/chat must not import contrib/sessions.
		files: [
			'src/vs/workbench/contrib/chat/**/*.ts'
		],
		excludeFiles: [
			// Existing violations; remove entries as they are fixed (https://github.com/microsoft/vscode/issues/346756)
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.ts',
			'src/vs/workbench/contrib/chat/browser/chatTipCatalog.ts',
			'src/vs/workbench/contrib/chat/test/browser/chatTipService.test.ts',
			'src/vs/workbench/contrib/chat/test/browser/widget/chatContentParts/chatToolAuthenticationSubPart.test.ts'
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
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/**/*.ts',
			'src/vs/workbench/contrib/chat/browser/remoteAgentHost/**/*.ts'
		],
		excludeFiles: [
			// Existing violations; remove entries as they are fixed
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentCustomizationItemProvider.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostClientCustomizationsService.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerMigrationProvider.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerSupport.ts',
			'src/vs/workbench/contrib/chat/browser/agentSessions/agentHost/agentHostMcpServerSupportScope.ts'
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
			'src/vs/workbench/contrib/chat/common/customizationHarness/**/*.ts'
		],
		rules: {
			'local/code-no-restricted-path-imports': [
				'error',
				{
					'paths': [
						chatMustNotImportSessions,
						...localCustomizationServicePaths,
						{
							'pattern': 'src/vs/platform/agentHost/**',
							'message': 'The customization harness contracts are shared by every harness and must not depend on the Agent Host. See "Service ownership" in src/vs/sessions/AI_CUSTOMIZATIONS.md.'
						}
					]
				}
			]
		}
	},
	{
		files: [
			'src/vs/workbench/contrib/notebook/browser/view/renderers/*.ts'
		],
		rules: {
			'local/code-no-runtime-import': [
				'error',
				{
					'src/vs/workbench/contrib/notebook/browser/view/renderers/webviewPreloads.ts': [
						'**/*'
					]
				}
			],
			'local/code-limited-top-functions': [
				'error',
				{
					'src/vs/workbench/contrib/notebook/browser/view/renderers/webviewPreloads.ts': [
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
			'src/vs/workbench/contrib/terminal/**/*.ts',
			'src/vs/workbench/contrib/terminalContrib/**/*.ts',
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
		// These rules need type information: oxlint runs them with --type-aware (see typeAwareLintFolders in build/lib/changedFiles.ts).
		rules: {
			'@typescript-eslint/prefer-optional-chain': 'warn',
			'@typescript-eslint/prefer-readonly': 'warn',
			'@typescript-eslint/consistent-generic-constructors': ['warn', 'constructor'],
		}
	},
	// Allow querySelector/querySelectorAll in test files - it's acceptable for test assertions
	{
		files: [
			'src/vs/**/test/**/*.ts',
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

// Bun lacks the native JSDoc plugin. Oxlint checks the API declaration separately.
if (!process.env.VSWORK_BUN_LINT) {
	overrides.push({
		files: ['**/vscode.d.ts'],
		plugins: ['jsdoc'],
		rules: {
			'jsdoc/check-tag-names': ['warn', { definedTags: ['return', 'hidden', 'reference', 'note'] }],
			'jsdoc/require-returns': 'warn'
		}
	});
}

export default defineConfig({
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
});
