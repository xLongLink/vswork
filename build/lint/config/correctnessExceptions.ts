/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { LintOverride } from './types.ts';
import { typeAwareLintFolders } from './typeAware.ts';

// Narrow or remove these exceptions as existing violations are fixed.
export const correctnessExceptions: LintOverride[] = [
	{
		files: ['**/*'],
		rules: {
			'no-control-regex': 'off',
			'no-ex-assign': 'off',
			'no-extra-boolean-cast': 'off',
			'no-self-assign': 'off',
			'no-unsafe-optional-chaining': 'off',
			'no-unused-expressions': 'off',
			'no-unused-vars': 'off',
			'no-useless-escape': 'off',
			'typescript/no-this-alias': 'off',
			'unicorn/no-new-array': 'off',
			'unicorn/no-useless-spread': 'off',
			'unicorn/prefer-string-starts-ends-with': 'off',
		},
	},
	{
		files: typeAwareLintFolders.map(folder => folder + '**'),
		rules: {
			'typescript/await-thenable': 'off',
			'typescript/no-base-to-string': 'off',
			'typescript/no-floating-promises': 'off',
			'typescript/no-misused-spread': 'off',
			'typescript/no-redundant-type-constituents': 'off',
			'typescript/restrict-template-expressions': 'off',
			'typescript/unbound-method': 'off',
		},
	},
	{
		files: ['src/**'],
		rules: {
			'no-constant-condition': 'off',
			'no-irregular-whitespace': 'off',
			'typescript/no-duplicate-enum-values': 'off',
			'typescript/no-non-null-asserted-optional-chain': 'off',
			'typescript/no-unnecessary-parameter-property-assignment': 'off',
			'typescript/no-wrapper-object-types': 'off',
			'typescript/prefer-as-const': 'off',
			'unicorn/no-await-in-promise-methods': 'off',
			'unicorn/no-empty-file': 'off',
			'unicorn/no-thenable': 'off',
			'unicorn/no-useless-fallback-in-spread': 'off',
		},
	},
	{
		files: [
			'build/lib/git.ts',
			'build/lib/nls-analysis.ts',
			'build/lib/policies/policyGenerator.ts',
			'build/lib/stylelint/validateVariableNames.ts',
			'build/lib/test/policyConversion.test.ts',
			'src/extensions/emmet/src/incrementDecrement.ts',
		],
		rules: { 'no-cond-assign': 'off' },
	},
	{
		files: [
			'src/platform/src/contextkey/test/common/contextkey.test.ts',
			'src/workbench/src/browser/actions/developerActions.ts',
			'src/workbench/src/contrib/files/browser/fileActions.ts',
			'src/workbench/src/test/browser/componentFixtures/fixtureUtils.ts',
		],
		rules: { 'no-constant-binary-expression': 'off' },
	},
	{ files: ['src/workbench/src/contrib/chat/browser/aiCustomization/aiCustomizationDiscoveryPage.ts'], rules: { 'no-dupe-else-if': 'off' } },
	{
		files: [
			'src/core/src/amdX.ts',
			'src/core/src/common/stopwatch.ts',
			'src/core/src/common/worker/webWorkerBootstrap.ts',
			'src/editor/src/monaco.d.ts',
			'src/workbench/src/contrib/notebook/browser/view/renderers/webviewPreloads.ts',
		],
		rules: { 'no-shadow-restricted-names': 'off' },
	},
	{
		files: [
			'src/extensions/tunnel-forwarding/src/extension.ts',
			'src/core/src/common/event.ts',
			'src/core/src/test/common/types.test.ts',
			'src/editor/src/contrib/inlayHints/browser/inlayHintsController.ts',
			'src/workbench/src/contrib/chat/browser/promptSyntax/pickers/promptFilePickers.ts',
			'src/workbench/src/contrib/extensions/browser/extensionsViews.ts',
		],
		rules: { 'no-unassigned-vars': 'off' },
	},
	{ files: ['src/workbench/src/contrib/inlineChat/browser/inlineChatZoneWidget.ts'], rules: { 'no-unused-private-class-members': 'off' } },
	{
		files: [
			'src/extensions/git/src/postCommitCommands.ts',
			'src/core/src/amdX.ts',
			'src/workbench/src/api/browser/mainThreadFileSystem.ts',
			'src/workbench/src/contrib/chat/browser/actions/chatImportExport.ts',
			'src/workbench/src/contrib/notebook/browser/services/notebookWorkerServiceImpl.ts',
		],
		rules: { 'no-useless-catch': 'off' },
	},
	{ files: ['src/workbench/src/contrib/debug/browser/debugViewlet.ts'], rules: { 'no-useless-rename': 'off' } },
	{ files: ['src/workbench/src/contrib/chat/browser/actions/codeBlockOperations.ts'], rules: { 'require-yield': 'off' } },
	{
		files: [
			'src/workbench/src/api/common/extHostTunnelService.ts',
			'src/workbench/src/contrib/interactive/browser/interactiveEditor.ts',
			'src/workbench/src/contrib/replNotebook/browser/replEditor.ts',
			'src/workbench/src/contrib/search/browser/searchActionsBase.ts',
			'src/workbench/src/contrib/terminalContrib/chatAgentTools/browser/taskHelpers.ts',
		],
		rules: { 'oxc/const-comparisons': 'off' },
	},
	{
		files: [
			'src/workbench/src/contrib/chat/test/browser/widget/chatWorkingLogoAtlas.test.ts',
			'src/workbench/src/contrib/notebook/browser/diff/notebookDiffOverviewRuler.ts',
		],
		rules: { 'oxc/erasing-op': 'off' },
	},
	{ files: ['src/workbench/src/services/textfile/test/browser/textFileEditorModel.test.ts'], rules: { 'oxc/missing-throw': 'off' } },
	{
		files: [
			'src/extensions/ipynb/src/test/serializers.test.ts',
			'src/editor/src/test/common/model/intervalTree.test.ts',
			'src/workbench/src/browser/parts/editor/editorCommandsContext.ts',
			'src/workbench/src/contrib/preferences/browser/settingsTree.ts',
			'src/workbench/src/contrib/preferences/browser/tocTree.ts',
		],
		rules: { 'oxc/only-used-in-recursion': 'off' },
	},
	{
		files: [
			'src/typings/editContext.d.ts',
			'src/platform/src/files/browser/webFileSystemAccess.ts',
		],
		rules: { 'typescript/no-misused-new': 'off' },
	},
	{
		files: [
			'src/editor/src/common/languages.ts',
			'src/platform/src/files/browser/webFileSystemAccess.ts',
			'src/workbench/src/services/sessions/browser/sessionHost.ts',
		],
		rules: { 'typescript/no-unsafe-declaration-merging': 'off' },
	},
	{
		files: [
			'build/vite/index.ts',
			'build/vite/setup-dev.ts',
		],
		rules: { 'typescript/triple-slash-reference': 'off' },
	},
	{
		files: [
			'src/platform/src/files/test/node/diskFileService.integrationTest.ts',
			'src/platform/src/files/test/node/nodejsWatcher.test.ts',
			'src/workbench/src/common/configuration.ts',
			'src/workbench/src/contrib/chat/browser/actions/chatToolPicker.ts',
		],
		rules: { 'unicorn/no-single-promise-in-promise-methods': 'off' },
	},
	{
		files: [
			'src/extensions/html-language-features/server/src/test/folding.test.ts',
			'src/workbench/src/api/common/extHostNotebookDocumentSaveParticipant.ts',
		],
		rules: { 'unicorn/no-unnecessary-await': 'off' },
	},
	{
		files: [
			'src/editor/src/browser/widget/diffEditor/features/gutterFeature.ts',
			'src/editor/src/browser/widget/diffEditor/features/revertButtonsFeature.ts',
		],
		rules: { 'unicorn/no-useless-length-check': 'off' },
	},
];
