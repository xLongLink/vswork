/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { serve } from './server.mts';
import { $ } from 'bun';

const PORT = 8563;

const server = await serve(import.meta.dirname, PORT);
try {
	for (const browser of ['chromium', 'firefox']) {
		await $`BROWSER=${browser} bun run --bun mocha ./*.test.ts --headless`;
	}
} finally {
	server.close();
	server.closeAllConnections();
}
