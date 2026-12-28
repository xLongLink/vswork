/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from "@vswork/core/common/event.js";
import { CancellationToken } from "@vswork/core/common/cancellation.js";
import { URI } from "@vswork/core/common/uri.js";
import {
  IActiveCodeEditor,
  ICodeEditor,
} from "@vswork/editor/browser/editorBrowser.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  IInlineChatSession,
  IInlineChatSessionService,
} from "@vswork/workbench/contrib/inlineChat/browser/inlineChatSessionService.js";

class NullInlineChatSessionService implements IInlineChatSessionService {
  declare _serviceBrand: undefined;

  readonly onWillStartSession: Event<IActiveCodeEditor> = Event.None;
  readonly onDidChangeSessions: Event<this> = Event.None;

  dispose(): void {}

  createSession(
    _editor: ICodeEditor,
    _isNotebook: boolean,
    _token: CancellationToken,
  ): Promise<IInlineChatSession> {
    return Promise.reject(
      new Error(
        "Inline chat sessions are not supported in the sessions window",
      ),
    );
  }

  getSessionByTextModel(_uri: URI): IInlineChatSession | undefined {
    return undefined;
  }

  getSessionBySessionUri(_uri: URI): IInlineChatSession | undefined {
    return undefined;
  }
}

registerSingleton(
  IInlineChatSessionService,
  NullInlineChatSessionService,
  InstantiationType.Delayed,
);
