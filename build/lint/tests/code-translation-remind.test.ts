/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { testRule } from './testRule.ts';

const code = `import { localize } from '../../../../nls.js';`;

testRule('code-translation-remind', {
	valid: [
		{ filename: '/repo/src/workbench/src/contrib/chat/browser/example.ts', code },
		{ filename: String.raw`C:\repo\src\vs\workbench\contrib\chat\browser\example.ts`, code },
	],
	invalid: [
		{ filename: '/repo/src/sessions/src/contrib/unregistered/browser/example.ts', code, errors: [{ messageId: 'missing' }] },
		{ filename: String.raw`C:\repo\src\vs\sessions\contrib\unregistered\browser\example.ts`, code, errors: [{ messageId: 'missing' }] },
	],
}, 'js');
