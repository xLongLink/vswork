/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseAutomationArgs, parseBrowser } from '../../automation';

const { values, positionals } = parseAutomationArgs({
    extensionDevelopmentPath: { type: 'string' },
    video: { type: 'boolean' },
    autostart: { type: 'boolean' },
    dev: { type: 'boolean' }
});

export const opts = { ...values, browser: parseBrowser(values.browser) };
export const [scenarioArgument] = positionals;
