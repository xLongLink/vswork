/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChatViewFactory } from '@vswork/workbench/contrib/sessions/browser/chat/chatView.js';
import { INewSessionViewOptions } from '@vswork/workbench/contrib/sessions/browser/parts/chatView.js';

import { getMobileFileAttachmentAccessibilityHelp } from './mobileFileContext.js';
import { mobileNewSessionPresentation } from './mobileNewSessionPresentation.js';

export class MobileChatViewFactory extends ChatViewFactory {
    protected override readonly viewOptions: INewSessionViewOptions = {
        newSessionPresentation: mobileNewSessionPresentation,
        newSessionInput: { getAccessibilityHelp: getMobileFileAttachmentAccessibilityHelp },
        inputEditorOptions: { fontSize: 16, lineHeight: 24 }
    };
}
