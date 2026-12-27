/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { parseArgs } from 'node:util';

const args = process.argv.slice(2);
const electronArgs = args.indexOf('--electronArgs');
if (electronArgs >= 0 && args[electronArgs + 1]?.startsWith('-')) {
	args.splice(electronArgs, 2, `--electronArgs=${args[electronArgs + 1]}`);
}

const { values, positionals } = parseArgs({
	args,
	allowNegative: true,
	allowPositionals: true,
	options: {
		browser: { type: 'string' },
		build: { type: 'string' },
		'wait-time': { type: 'string' },
		'test-repo': { type: 'string' },
		electronArgs: { type: 'string' },
		extensionDevelopmentPath: { type: 'string' },
		verbose: { type: 'boolean', default: false },
		remote: { type: 'boolean' },
		web: { type: 'boolean' },
		headless: { type: 'boolean' },
		video: { type: 'boolean' },
		autostart: { type: 'boolean' },
		dev: { type: 'boolean' }
	}
});

const { browser } = values;
if (
	browser !== undefined &&
	browser !== 'chromium' &&
	browser !== 'webkit' &&
	browser !== 'firefox' &&
	browser !== 'chromium-msedge' &&
	browser !== 'chromium-chrome'
) {
	throw new Error(`Unknown browser: ${browser}`);
}

export const opts: typeof values & { browser: typeof browser } = { ...values, browser };
export const [scenarioArgument] = positionals;
