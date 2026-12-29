/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import {
    buildToolResultResourceUri,
    parseMcpResourceUri,
    parseToolResultResourceUri
} from '../../src/common/mcpResourceUri.js';

suite('Agent tool result resources', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('changing the display path preserves the session lookup and cannot redirect it to MCP', () => {
        const sessionUri = 'agent://host/chat?id=a%23b';
        const toolCallId = 'call/1#2';
        const resource = URI.parse(buildToolResultResourceUri(sessionUri, toolCallId, 0, 'folder/image.png'));
        const renamed = resource.with({ path: '/other.png' });
        assert.deepStrictEqual(parseToolResultResourceUri(renamed), { sessionUri, toolCallId, ordinal: 0 });
        assert.strictEqual(parseMcpResourceUri(renamed), undefined);
    });
});
