/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Button } from '@vswork/core/browser/ui/button/button.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { Command } from '@vswork/editor/common/languages.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { defaultButtonStyles } from '@vswork/platform/theme/browser/defaultStyles.js';

import { IChatCommandButton } from '../../../common/chatService/chatService.js';
import { IChatProgressRenderableResponseContent } from '../../../common/model/chatModel.js';
import { isResponseVM } from '../../../common/model/chatViewModel.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';

const $ = dom.$;

/** Whether the commands of what is drawn for `context` can be run. Those of a restored response can't, as it can come from an imported file. */
export function areChatCommandsEnabled(context: IChatContentPartRenderContext): boolean {
    return !isResponseVM(context.element) || !context.element.isStale;
}

/** A button that runs a command of a response, or that only says it is not available when `enabled` is not set. It is disposed with `store`. */
export function renderChatCommandButton(
    container: HTMLElement,
    command: Command,
    enabled: boolean,
    secondary: boolean | undefined,
    commandService: ICommandService,
    store: DisposableStore
): Button {
    const tooltip = enabled
        ? command.tooltip
        : localize('commandButtonDisabled', 'Button not available in restored chat');
    const button = store.add(
        new Button(container, { ...defaultButtonStyles, supportIcons: true, title: tooltip, secondary })
    );
    button.label = command.title;
    button.enabled = enabled;

    // TODO still need telemetry for command buttons
    store.add(
        button.onDidClick(() => {
            if (enabled) {
                commandService.executeCommand(command.id, ...(command.arguments ?? []))?.catch(onUnexpectedError);
            }
        })
    );
    return button;
}

export class ChatCommandButtonContentPart extends Disposable implements IChatContentPart {
    public readonly domNode: HTMLElement;

    constructor(
        commandButton: IChatCommandButton,
        context: IChatContentPartRenderContext,
        @ICommandService private readonly commandService: ICommandService
    ) {
        super();

        this.domNode = $('.chat-command-button');
        const enabled = areChatCommandsEnabled(context);

        // Render the primary button
        renderChatCommandButton(
            this.domNode,
            commandButton.command,
            enabled,
            commandButton.secondary,
            this.commandService,
            this._store
        );

        // Render additional buttons if any
        if (commandButton.additionalCommands) {
            for (const command of commandButton.additionalCommands) {
                renderChatCommandButton(this.domNode, command, enabled, true, this.commandService, this._store);
            }
        }
    }

    hasSameContent(other: IChatProgressRenderableResponseContent): boolean {
        // No other change allowed for this content type
        return other.kind === 'command';
    }
}
