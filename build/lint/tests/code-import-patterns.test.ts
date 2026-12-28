/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from 'node:path';
import { testRule } from './testRule.ts';

const filename = resolve(import.meta.dirname, '../../../test/smoke/src/example.ts');
const options = [{ target: 'test/smoke/**', restrictions: ['test/automation', 'test/smoke/**'] }];

testRule('code-import-patterns', {
	valid: [{ filename, options, code: `import '../../automation/';` }],
	invalid: [
		{ filename, options, code: `import '../../automation/private/';`, errors: [{ messageId: 'badImport' }] },
		{ filename, options, code: `import './.cache/private.js';`, errors: [{ messageId: 'badImport' }] }
	]
});
