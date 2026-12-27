/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { checkPackages, runHygiene } from './ci/hygiene.ts';
import * as task from './lib/gulp/task.ts';

task.task('check-package-json', async () => {
	checkPackages();
});
task.task('hygiene', runHygiene);
