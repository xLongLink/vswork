/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import { toEslintRuleId } from '../../oxlint.ts';
import { splitFiles } from '../changedFiles.ts';

suite('oxlint', () => {

	test('reports rules by their ESLint names', () => {
		assert.deepStrictEqual(
			['eslint(no-var)', 'typescript(no-explicit-any)', 'local(code-layering)', '@stylistic(semi)', undefined].map(toEslintRuleId),
			['no-var', '@typescript-eslint/no-explicit-any', 'local/code-layering', '@stylistic/semi', undefined]
		);
	});

	test('keeps every group within the limit for alternating long and short paths', () => {
		const files = Array.from({ length: 8 }, (_, index) => `${index}`.padEnd(index % 2 === 0 ? 18 : 5, 'x'));
		const maxLength = 30;
		const groups = splitFiles(files, maxLength);

		assert.deepStrictEqual({
			withinLimit: groups.every(group => group.join(' ').length + 1 <= maxLength),
			files: groups.flat().sort(),
		}, {
			withinLimit: true,
			files: files.slice().sort(),
		});
	});
});
