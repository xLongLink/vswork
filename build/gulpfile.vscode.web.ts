/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import * as task from './lib/gulp/task.ts';

task.task('compile-web-extensions-build', async () => (await import('./ci/extensions.ts')).packageWebExtensions());

for (const name of ['vscode-web', 'vscode-web-min', 'vscode-web-ci', 'vscode-web-min-ci']) {
	task.task(name, async () => {
		execFileSync('bun', ['run', name], { stdio: 'inherit' });
	});
}
