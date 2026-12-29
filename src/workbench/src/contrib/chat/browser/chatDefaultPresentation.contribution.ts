/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { ClipboardImageContextValuePick, FileContextValuePick } from './actions/chatContext.js';
import { ScreenshotContextContribution } from './actions/chatScreenshotContextPicker.js';
import { IChatAttachmentWidgetRegistry } from './attachments/chatAttachmentWidgetRegistry.js';
import { IChatContextPickService } from './attachments/chatContextPickService.js';
import { DefaultChatAttachmentWidgetRegistry } from './attachments/defaultChatAttachmentWidgetRegistry.js';
import { IChatEditPresentationService } from './widget/chatContentParts/chatEditPresentation.js';
import { DefaultChatEditPresentationService } from './widget/chatContentParts/defaultChatEditPresentation.js';

registerSingleton(IChatEditPresentationService, DefaultChatEditPresentationService, InstantiationType.Delayed);
registerSingleton(IChatAttachmentWidgetRegistry, DefaultChatAttachmentWidgetRegistry, InstantiationType.Delayed);
registerWorkbenchContribution2('chat.screenshotContext', ScreenshotContextContribution, WorkbenchPhase.AfterRestored);

class ChatAttachmentContextContribution extends Disposable {
    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @IChatContextPickService contextPickService: IChatContextPickService
    ) {
        super();
        this._register(
            contextPickService.registerChatContextItem(
                instantiationService.createInstance(ClipboardImageContextValuePick, true)
            )
        );
        this._register(
            contextPickService.registerChatContextItem(instantiationService.createInstance(FileContextValuePick))
        );
    }
}

registerWorkbenchContribution2(
    'chat.attachmentContext',
    ChatAttachmentContextContribution,
    WorkbenchPhase.AfterRestored
);
