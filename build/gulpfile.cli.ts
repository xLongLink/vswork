/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as task from './lib/gulp/task.ts';
import { compileCli, watchCli } from './next/cli.ts';

task.task('compile-cli', compileCli);
task.task('watch-cli', watchCli);
