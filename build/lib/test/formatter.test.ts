/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { suite, test } from 'node:test';
import { checkFormatting } from '../formatter.ts';

suite('formatter', () => {

	test('checks staged contents independently of the formatted working tree', () => {
		const file = ['src/vs/base/common/arrays.ts'];
		assert.ok(checkFormatting(file));
		assert.ok(!checkFormatting(file, Buffer.from('const x=1;\n')));
		assert.ok(checkFormatting(file, Buffer.from('const x = 1;\n')));
	});
});
