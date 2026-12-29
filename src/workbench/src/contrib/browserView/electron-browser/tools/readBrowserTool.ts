/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import type { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { localize } from '@vswork/core/nls.js';
import { BrowserChatToolReferenceName } from '@vswork/platform/browserView/common/browserChatToolReferenceNames.js';
import { IPlaywrightService } from '@vswork/platform/browserView/common/playwrightService.js';

import {
    type CountTokensCallback,
    type IPreparedToolInvocation,
    type IToolData,
    type IToolImpl,
    type IToolInvocation,
    type IToolInvocationPreparationContext,
    type IToolResult,
    ToolDataSource,
    type ToolProgress
} from '../../../chat/common/tools/languageModelToolsService.js';
import { createBrowserPageLink, errorResult, getSessionId } from './browserToolHelpers.js';
import { OpenPageToolId } from './openBrowserTool.js';

export const ReadBrowserToolData: IToolData = {
    id: 'read_page',
    toolReferenceName: BrowserChatToolReferenceName.ReadPage,
    displayName: localize('readBrowserTool.displayName', 'Read Page'),
    userDescription: localize('readBrowserTool.userDescription', 'Read the content of a browser page'),
    modelDescription: 'Get a snapshot of the current browser page state. This is better than screenshot.',
    icon: Codicon.fileText,
    source: ToolDataSource.Internal,
    inputSchema: {
        type: 'object',
        properties: {
            pageId: {
                type: 'string',
                description: `The browser page ID to read, acquired from context or the open tool.`
            }
        },
        required: ['pageId']
    }
};

interface IReadBrowserToolParams {
    pageId: string;
}

export class ReadBrowserTool implements IToolImpl {
    constructor(@IPlaywrightService private readonly playwrightService: IPlaywrightService) {}

    prepareToolInvocation(
        _context: IToolInvocationPreparationContext,
        _token: CancellationToken
    ): Promise<IPreparedToolInvocation | undefined> {
        return asPromise(() => {
            const link = createBrowserPageLink((_context.parameters as IReadBrowserToolParams).pageId);
            return {
                invocationMessage: new MarkdownString(localize('browser.read.invocation', 'Reading {0}', link)),
                pastTenseMessage: new MarkdownString(localize('browser.read.past', 'Read {0}', link))
            };
        });
    }

    async invoke(
        invocation: IToolInvocation,
        _countTokens: CountTokensCallback,
        _progress: ToolProgress,
        _token: CancellationToken
    ): Promise<IToolResult> {
        const params = invocation.parameters as IReadBrowserToolParams;
        const sessionId = getSessionId(invocation);

        if (!params.pageId) {
            return errorResult(`No page ID provided. Use '${OpenPageToolId}' first.`);
        }

        const summary = await this.playwrightService.getSummary(sessionId, params.pageId);
        if (!summary) {
            return errorResult('No page summary available.');
        }

        return { content: [{ kind: 'text', value: summary }] };
    }
}
