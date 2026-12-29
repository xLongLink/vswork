/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IPlaywrightService } from '@vswork/platform/browserView/common/playwrightService.js';
import { IAgentNetworkFilterService } from '@vswork/platform/networkFilter/common/networkFilterService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import { BrowserEditorInput } from '../../../../../src/contrib/browserView/common/browserEditorInput.js';
import {
    BrowserViewSharingState,
    IBrowserViewModel,
    IBrowserViewWorkbenchService
} from '../../../../../src/contrib/browserView/common/browserView.js';
import { ScreenshotBrowserTool } from '../../../../../src/contrib/browserView/electron-browser/tools/screenshotBrowserTool.js';
import { IEditorGroupsService } from '../../../../../src/services/editor/common/editorGroupsService.js';

suite('ScreenshotBrowserTool', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('sandboxed Copilot screenshots reject shared user pages and policy-blocked isolated pages before capture', async () => {
        const restrictions = {
            sandboxEnabled: true,
            allowNetwork: true,
            allowedDomains: [],
            deniedDomains: ['blocked.example']
        };
        const models = [
            upcastPartial<IBrowserViewModel>({ owner: { type: 'user' }, url: 'https://allowed.example' }),
            upcastPartial<IBrowserViewModel>({
                owner: { type: 'agent', sessionId: 'chat:session' },
                sandboxSessionId: 'chat:session',
                url: 'https://blocked.example'
            })
        ];
        const errors: (string | boolean | undefined)[] = [];
        for (const model of models) {
            const sharedModel = upcastPartial<IBrowserViewModel>({
                ...model,
                sharingState: BrowserViewSharingState.Shared,
                captureScreenshot: () => {
                    return Promise.reject(new Error('Must not capture a disallowed page'));
                }
            });
            const input = upcastPartial<BrowserEditorInput>({ resolve: () => Promise.resolve(sharedModel) });
            const tool = new ScreenshotBrowserTool(
                upcastPartial<IBrowserViewWorkbenchService>({ getKnownBrowserViews: () => new Map([['page', input]]) }),
                upcastPartial<IPlaywrightService>({}),
                upcastPartial<ITelemetryService>({}),
                upcastPartial<IEditorGroupsService>({}),
                upcastPartial<IAgentNetworkFilterService>({
                    isUriAllowed: () => false,
                    formatError: () => 'Blocked by session network policy'
                })
            );
            const result = await tool.invoke(
                {
                    callId: 'test',
                    toolId: 'screenshot_page',
                    parameters: { pageId: 'page' },
                    context: { sessionResource: URI.parse('chat:session'), sandboxNetworkRestrictions: restrictions }
                },
                () => Promise.resolve(0),
                { report: () => {} },
                CancellationToken.None
            );
            errors.push(result.toolResultError);
        }
        assert.deepStrictEqual(errors, [
            'No browser page found with ID page in this sandboxed session.',
            'Blocked by session network policy'
        ]);
    });
});
