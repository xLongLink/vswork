/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseAutomationArgs, parseBrowser } from '../../automation';

const { values } = parseAutomationArgs({
    'stable-build': { type: 'string' },
    'skip-stable-build': { type: 'boolean' },
    shard: { type: 'string' },
    tracing: { type: 'boolean' },
    'fail-zero': { type: 'boolean' },
    f: { type: 'string', short: 'f' },
    g: { type: 'string', short: 'g' }
});

export const opts = { ...values, browser: parseBrowser(values.browser) };
