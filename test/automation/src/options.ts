/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

import type { ApplicationOptions } from './application';

export function parseAutomationArgs<const T extends ParseArgsOptionsConfig>(options: T) {
    const args = process.argv.slice(2);
    const electronArgs = args.indexOf('--electronArgs');
    if (electronArgs >= 0 && args[electronArgs + 1]?.startsWith('-')) {
        args.splice(electronArgs, 2, `--electronArgs=${args[electronArgs + 1]}`);
    }

    return parseArgs({
        args,
        allowNegative: true,
        allowPositionals: true,
        options: {
            ...options,
            browser: { type: 'string' },
            build: { type: 'string' },
            'wait-time': { type: 'string' },
            'test-repo': { type: 'string' },
            electronArgs: { type: 'string' },
            verbose: { type: 'boolean', default: false },
            remote: { type: 'boolean' },
            web: { type: 'boolean' },
            headless: { type: 'boolean' }
        }
    });
}

export function parseBrowser(browser: string | undefined): ApplicationOptions['browser'] {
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

    return browser;
}
