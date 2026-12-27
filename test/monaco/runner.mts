/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { serve } from './server.mts';
import cp from 'node:child_process';

const PORT = 8563;

const server = await serve(import.meta.dirname, PORT);
try {
	await runTest('chromium');
	await runTest('firefox');
} finally {
	server.close();
	server.closeAllConnections();
}

function runTest(browser: string) {
	return new Promise<void>((resolve, reject) => {
		const proc = cp.spawn(process.execPath, ['../../node_modules/mocha/bin/mocha', 'out/*.test.js', '--headless'], {
			env: { BROWSER: browser, ...process.env },
			stdio: 'inherit'
		});
		proc.on('error', reject);
		proc.on('exit', (code) => {
			if (code === 0) {
				resolve();
			} else {
				reject(code);
			}
		});
	});
}
