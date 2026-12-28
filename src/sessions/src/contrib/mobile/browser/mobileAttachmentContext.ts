/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from "@vswork/core/common/lifecycle.js";
import { IInstantiationService } from "@vswork/platform/instantiation/common/instantiation.js";
import {
  registerWorkbenchContribution2,
  WorkbenchPhase,
} from "@vswork/workbench/common/contributions.js";
import {
  BrowserScreenshotContextContribution,
  ClipboardImageContextValuePick,
} from "@vswork/workbench/contrib/chat/browser/actions/chatContext.js";
import { IChatContextPickService } from "@vswork/workbench/contrib/chat/browser/attachments/chatContextPickService.js";
import { MobileFileContextValuePick } from "./mobileFileContext.js";

class MobileAttachmentContextContribution extends Disposable {
  constructor(
    @IInstantiationService instantiationService: IInstantiationService,
    @IChatContextPickService contextPickService: IChatContextPickService,
  ) {
    super();
    this._register(
      contextPickService.registerChatContextItem(
        instantiationService.createInstance(
          ClipboardImageContextValuePick,
          false,
        ),
      ),
    );
    this._register(
      contextPickService.registerChatContextItem(
        instantiationService.createInstance(
          MobileFileContextValuePick,
          "files",
          undefined,
        ),
      ),
    );
    this._register(
      contextPickService.registerChatContextItem(
        instantiationService.createInstance(
          MobileFileContextValuePick,
          "photos",
          undefined,
        ),
      ),
    );
  }
}

registerWorkbenchContribution2(
  "chat.mobileAttachmentContext",
  MobileAttachmentContextContribution,
  WorkbenchPhase.AfterRestored,
);
registerWorkbenchContribution2(
  "chat.mobileScreenshotContext",
  BrowserScreenshotContextContribution,
  WorkbenchPhase.AfterRestored,
);
