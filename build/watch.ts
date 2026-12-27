/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { $ } from 'bun';
import { watchBuild } from './lib/watchBuild.ts';

await watchBuild(import.meta.dirname, async () => {
	await $`bun check --no-script -p ${import.meta.dirname} --incremental`.nothrow();
}, file => /\.(?:[mc]?ts|json)$/.test(file));
