/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseArgs } from 'node:util';

export const { values: options } = parseArgs({
    allowNegative: true,
    options: {
        commit: { type: 'string', short: 'c' },
        quality: { type: 'string', short: 'q' },
        cleanup: { type: 'boolean', default: true },
        'signing-check': { type: 'boolean', default: true },
        headless: { type: 'boolean', default: true },
        detection: { type: 'boolean', default: true },
        grep: { type: 'string', short: 'g' },
        fgrep: { type: 'string', short: 'f' },
        'test-results': { type: 'string', short: 't' },
        timeout: { type: 'string' },
        'screenshots-dir': { type: 'string', short: 's' },
        'crash-dumps-dir': { type: 'string', short: 'd' },
        'artifacts-dir': { type: 'string' },
        'setuid-sandbox': { type: 'boolean', default: false },
        verbose: { type: 'boolean', short: 'v', default: false },
        help: { type: 'boolean', short: 'h' }
    }
});
