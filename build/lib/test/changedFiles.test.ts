/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import config from '../../../oxlint.config.ts';
import { getChangedFiles, getChangedFilesScope, getLintScope, getHygieneScope, parseNameStatus, type IChangedFile } from '../changedFiles.ts';
import { typeAwareLintFolders } from '../../lint/config/typeAware.ts';

function modified(...paths: string[]): IChangedFile[] {
	return paths.map(path => ({ path, deleted: false }));
}

function deleted(...paths: string[]): IChangedFile[] {
	return paths.map(path => ({ path, deleted: true }));
}

function noFiles(): string[] {
	throw new Error('Unexpected file listing');
}

suite('changedFiles', () => {

	test('parses git name-status output', () => {
		assert.deepStrictEqual(parseNameStatus('M\0src/a.ts\0A\0src/b ts.ts\0D\0src/c.ts\0T\0src/d.ts\0'), [
			...modified('src/a.ts', 'src/b ts.ts'),
			...deleted('src/c.ts'),
			...modified('src/d.ts'),
		]);
	});

	test('lists no changes between HEAD and HEAD', () => {
		assert.deepStrictEqual(getChangedFiles('HEAD'), []);
	});

	test('checks every file when the changes cannot be listed', () => {
		const scope = getChangedFilesScope('refs/heads/does-not-exist', () => assert.fail('Unexpected scope computation'));
		assert.deepStrictEqual({ kind: scope.kind, reason: scope.reason.startsWith('the files changed since refs/heads/does-not-exist could not be listed') }, { kind: 'full', reason: true });
	});

	suite('Oxlint', () => {

		test('lints the changed files that the full lint covers', () => {
			assert.deepStrictEqual(getLintScope([
				...modified(
					'src/core/src/common/strings.ts',
					'src/core/src/common/arrays.ts',
					'.github/workflows/workspace_image/image.ts',
					'README.md',
					'src/core/src/browser/ui/button/button.css',
					'src/extensions/git/src/api/git.d.ts',
					'src/workbench/src/contrib/terminal/browser/xterm-private.d.ts',
					'src/extensions/html-language-features/server/lib/jquery.d.ts',
					'src/workbench/src/contrib/debug/common/debugProtocol.d.ts',
				),
				...deleted('src/core/src/common/async.ts'),
			], noFiles), {
				kind: 'files',
				files: [
					'.github/workflows/workspace_image/image.ts',
					'src/core/src/common/arrays.ts',
					'src/core/src/common/strings.ts',
					'src/extensions/git/src/api/git.d.ts',
					'src/workbench/src/contrib/terminal/browser/xterm-private.d.ts',
				],
				reason: 'changed files',
			});
		});

		test('lints every file when a change can affect unchanged files', () => {
			assert.deepStrictEqual([
				modified('oxlint.config.ts'),
				modified('src/extensions/git/.oxlintrc.json'),
				modified('build/lint/code-no-any-casts.ts'),
				modified('package.json'),
				deleted('bun.lock'),
				modified('build/lib/i18n.resources.json'),
				modified('src/core/src/common/arrays.ts', 'build/filters.ts'),
			].map(changes => getLintScope(changes, noFiles)), [
				{ kind: 'full', reason: 'oxlint.config.ts changed' },
				{ kind: 'full', reason: 'src/extensions/git/.oxlintrc.json changed' },
				{ kind: 'full', reason: 'build/lint/code-no-any-casts.ts changed' },
				{ kind: 'full', reason: 'package.json changed' },
				{ kind: 'full', reason: 'bun.lock changed' },
				{ kind: 'full', reason: 'build/lib/i18n.resources.json changed' },
				{ kind: 'full', reason: 'build/filters.ts changed' },
			]);
		});

		test('lints the extensions with type information when their types can change', () => {
			const listed: (readonly string[])[] = [];
			const listFiles = (folders: readonly string[]) => {
				listed.push(folders);
				return ['src/extensions/simple-browser/src/extension.ts', 'src/extensions/simple-browser/package.json', 'src/extensions/typescript-language-features/src/api.ts'];
			};
			assert.deepStrictEqual({
				scopes: [
					getLintScope(modified('src/core/src/common/arrays.ts', 'src/extensions/simple-browser/src/extension.ts'), listFiles),
					getLintScope(deleted('src/vscode-dts/vscode.proposed.externalUriOpener.d.ts'), listFiles),
					getLintScope(modified('src/extensions/package.json'), listFiles),
				],
				listed,
			}, {
				scopes: [{
					kind: 'files',
					files: ['src/core/src/common/arrays.ts', 'src/extensions/simple-browser/src/extension.ts', 'src/extensions/typescript-language-features/src/api.ts'],
					reason: 'changed files, plus the extensions linted with type information because src/extensions/simple-browser/src/extension.ts changed',
				}, {
					kind: 'files',
					files: ['src/extensions/simple-browser/src/extension.ts', 'src/extensions/typescript-language-features/src/api.ts'],
					reason: 'changed files, plus the extensions linted with type information because src/vscode-dts/vscode.proposed.externalUriOpener.d.ts changed',
				}, {
					kind: 'files',
					files: ['src/extensions/simple-browser/src/extension.ts', 'src/extensions/typescript-language-features/src/api.ts'],
					reason: 'changed files, plus the extensions linted with type information because src/extensions/package.json changed',
				}],
				listed: [typeAwareLintFolders, typeAwareLintFolders, typeAwareLintFolders],
			});
		});

		test('knows every extension that oxlint checks with type information', () => {
			const typeAwareRules = ['@typescript-eslint/prefer-optional-chain', '@typescript-eslint/prefer-readonly'];
			const typeAwarePaths = (config.overrides ?? [])
				.filter(entry => typeAwareRules.some(rule => entry.rules?.[rule] !== undefined && entry.rules[rule] !== 'off'))
				.flatMap(entry => entry.files ?? ['**']);
			assert.deepStrictEqual({
				found: typeAwarePaths.length > 0,
				uncovered: typeAwarePaths.filter(p => !typeAwareLintFolders.some(folder => p.startsWith(folder))),
			}, { found: true, uncovered: [] });
		});
	});

	suite('hygiene', () => {

		test('checks the changed files', () => {
			assert.deepStrictEqual(getHygieneScope([
				...modified('src/core/src/common/strings.ts', 'README.md'),
				...deleted('src/core/src/common/async.ts'),
			]), {
				kind: 'files',
				files: ['README.md', 'src/core/src/common/strings.ts'],
				reason: 'changed files',
			});
		});

		test('checks every file when the checks change', () => {
			assert.deepStrictEqual([
				modified('build/hygiene.ts'),
				modified('build/lib/stylelint/vscode-known-variables.json'),
				modified('bunfig.toml'),
				deleted('bun.lock'),
			].map(changes => getHygieneScope(changes)), [
				{ kind: 'full', reason: 'build/hygiene.ts changed' },
				{ kind: 'full', reason: 'build/lib/stylelint/vscode-known-variables.json changed' },
				{ kind: 'full', reason: 'bunfig.toml changed' },
				{ kind: 'full', reason: 'bun.lock changed' },
			]);
		});
	});
});
