/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as task from '../lib/task.ts';

task.task('compile-web-extensions-build', async () => (await import('../ci/extensions.ts')).packageWebExtensions());

for (const name of ['vscode-web', 'vscode-web-min', 'vscode-web-ci', 'vscode-web-min-ci']) {
	task.task(name, async () => {
		const { buildWeb } = await import('../ci/web.ts');
		await buildWeb(name.includes('-min'), name.endsWith('-ci'));
	});
}
