/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { URI } from '@vswork/core/common/uri.js';

import { ChatContextIconPath } from '../attachments/chatVariableEntries.js';

export interface IChatContextItem {
    iconPath?: ChatContextIconPath;
    label?: string;
    resourceUri?: URI;
    modelDescription?: string;
    tooltip?: IMarkdownString;
    handle: number;
    value?: string;
    command?: { id: string };
}

export interface IChatWorkspaceContextProvider {
    provideWorkspaceChatContext(token: CancellationToken): Promise<IChatContextItem[]>;
}

export interface IChatExplicitContextProvider {
    provideChatContext(token: CancellationToken): Promise<IChatContextItem[]>;
    resolveChatContext(context: IChatContextItem, token: CancellationToken): Promise<IChatContextItem>;
}

export interface IChatResourceContextProvider {
    provideChatContext(
        resource: URI,
        withValue: boolean,
        viewType: string | undefined,
        token: CancellationToken
    ): Promise<IChatContextItem | undefined>;
    resolveChatContext(context: IChatContextItem, token: CancellationToken): Promise<IChatContextItem>;
}
