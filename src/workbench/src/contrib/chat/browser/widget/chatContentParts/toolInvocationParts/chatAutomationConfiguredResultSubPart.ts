/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from "@vswork/core/browser/dom.js";
import { ButtonWithIcon } from "@vswork/core/browser/ui/button/button.js";
import { Codicon } from "@vswork/core/common/codicons.js";
import { localize } from "@vswork/core/nls.js";
import { ICommandService } from "@vswork/platform/commands/common/commands.js";
import { IMarkdownRenderer } from "@vswork/platform/markdown/browser/markdownRenderer.js";
import { defaultButtonStyles } from "@vswork/platform/theme/browser/defaultStyles.js";
import { IWorkbenchEnvironmentService } from "../../../../../../services/environment/common/environmentService.js";
import {
  IChatAutomationConfiguredData,
  IChatToolInvocation,
  IChatToolInvocationSerialized,
} from "../../../../common/chatService/chatService.js";
import { IChatCodeBlockInfo } from "../../../chat.js";
import { IChatContentPartRenderContext } from "../chatContentParts.js";
import { BaseChatToolInvocationSubPart } from "./chatToolInvocationSubPart.js";
import "../media/chatSessionCreatedResult.css";

/**
 * Renders an Automation create/update result, with navigation where the Automations view is available.
 */
export class ChatAutomationConfiguredResultSubPart extends BaseChatToolInvocationSubPart {
  public readonly domNode: HTMLElement;
  public readonly codeblocks: IChatCodeBlockInfo[] = [];

  constructor(
    toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized,
    data: IChatAutomationConfiguredData,
    _context: IChatContentPartRenderContext,
    _renderer: IMarkdownRenderer,
    @ICommandService private readonly commandService: ICommandService,
    @IWorkbenchEnvironmentService
    environmentService: IWorkbenchEnvironmentService,
  ) {
    super(toolInvocation);

    this.domNode = dom.$(".chat-open-session-result");
    const label =
      data.operation === "created"
        ? localize(
            "automationConfigured.created",
            "Created an automation: {0}",
            data.automationName,
          )
        : localize(
            "automationConfigured.updated",
            "Edited an automation: {0}",
            data.automationName,
          );
    if (!environmentService.isSessionsWindow) {
      this.domNode.textContent = label;
      return;
    }
    // `ButtonWithIcon` keeps the `codicon-*` classes off the button root, where they would restyle the label text.
    const button = this._register(
      new ButtonWithIcon(this.domNode, {
        ...defaultButtonStyles,
        secondary: true,
        title: localize(
          "automationConfigured.open",
          "Open automation {0}",
          data.automationName,
        ),
      }),
    );
    button.element.classList.add("chat-open-session-button");
    button.label = label;
    button.icon = Codicon.calendar;
    this._register(
      button.onDidClick(() =>
        this.commandService.executeCommand("sessionsView.manageAutomations"),
      ),
    );
  }
}
