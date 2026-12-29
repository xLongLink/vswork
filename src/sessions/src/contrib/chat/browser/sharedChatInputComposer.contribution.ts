/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { toErrorMessage } from '@vswork/core/common/errorMessage.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IsSessionsWindowContext } from '@vswork/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@vswork/workbench/common/contributions.js';
import { CHAT_CATEGORY } from '@vswork/workbench/contrib/chat/browser/actions/chatActions.js';
import { IChatExecuteActionContext } from '@vswork/workbench/contrib/chat/browser/actions/chatExecuteActions.js';
import { IChatWidgetService } from '@vswork/workbench/contrib/chat/browser/chat.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { SharedChatInputComposer } from '@vswork/workbench/contrib/sessions/browser/chat/sharedChatInputComposer.js';
import {
    registerSharedChatInputComposerToolbar,
    SharedChatInputComposerContribution
} from '@vswork/workbench/contrib/sessions/browser/chat/sharedChatInputComposerToolbar.js';
import { IScheduledChatsService } from '@vswork/workbench/contrib/sessions/browser/scheduledChatsService.js';
import { SessionsGrouping } from '@vswork/workbench/contrib/sessions/browser/views/sessionsListCommon.js';
import { SessionsViewGroupingContext } from '@vswork/workbench/contrib/sessions/browser/views/sessionsView.js';
import {
    ChatInputCanScheduleContext,
    ChatInputSupportsBackgroundContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { SEND_IN_BACKGROUND_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { SESSIONS_SEND_LATER_ENABLED_SETTING } from '@vswork/workbench/contrib/sessions/common/sessionConfig.js';

registerSharedChatInputComposerToolbar();

export class SendInBackgroundAction extends Action2 {
    constructor() {
        super({
            id: SEND_IN_BACKGROUND_COMMAND_ID,
            title: localize2('sessionsSharedChatInput.sendInBackground', 'Send in Background'),
            category: CHAT_CATEGORY,
            f1: true,
            precondition: ContextKeyExpr.and(
                IsSessionsWindowContext,
                ChatContextKeys.enabled,
                ChatInputSupportsBackgroundContext,
                ChatContextKeys.inputHasSendableContent,
                ChatContextKeys.inputBlocked.negate(),
                ChatContextKeys.chatSessionOptionsValid
            ),
            keybinding: [
                {
                    primary: KeyMod.Alt | KeyCode.Enter,
                    when: ChatContextKeys.inChatInput,
                    weight: KeybindingWeight.SessionsContrib
                },
                {
                    primary: KeyMod.CtrlCmd | KeyCode.Enter,
                    when: ContextKeyExpr.and(
                        ChatContextKeys.inChatInput,
                        SessionsViewGroupingContext.isEqualTo(SessionsGrouping.Inbox)
                    ),
                    weight: KeybindingWeight.SessionsContrib
                }
            ]
        });
    }

    override async run(accessor: ServicesAccessor, context?: IChatExecuteActionContext): Promise<void> {
        const widget = context?.widget ?? accessor.get(IChatWidgetService).lastFocusedWidget;
        if (widget) {
            await SharedChatInputComposer.getBackgroundComposer(widget)?.submit(true);
        }
    }
}

registerAction2(SendInBackgroundAction);

export class SendLaterAction extends Action2 {
    constructor() {
        super({
            id: 'sessions.sendLater',
            title: localize2('sessions.sendLater', 'Send Later...'),
            category: CHAT_CATEGORY,
            icon: Codicon.clock,
            f1: true,
            precondition: ContextKeyExpr.and(
                IsSessionsWindowContext,
                ChatContextKeys.enabled,
                ChatInputCanScheduleContext,
                ChatContextKeys.inputHasSendableContent,
                ChatContextKeys.inputBlocked.negate(),
                ChatContextKeys.currentlyEditing.negate(),
                ChatContextKeys.currentlyEditingInput.negate()
            ),
            menu: {
                id: MenuId.ChatExecuteSecondary,
                group: 'navigation',
                order: 99,
                when: ContextKeyExpr.and(
                    IsSessionsWindowContext,
                    ChatContextKeys.enabled,
                    ContextKeyExpr.equals(`config.${SESSIONS_SEND_LATER_ENABLED_SETTING}`, true),
                    ChatInputCanScheduleContext,
                    ChatContextKeys.currentlyEditing.negate(),
                    ChatContextKeys.currentlyEditingInput.negate()
                )
            }
        });
    }

    override async run(accessor: ServicesAccessor, context?: IChatExecuteActionContext): Promise<void> {
        const widget = context?.widget ?? accessor.get(IChatWidgetService).lastFocusedWidget;
        if (widget) {
            const notificationService = accessor.get(INotificationService);
            try {
                const composer = SharedChatInputComposer.getBackgroundComposer(widget);
                if (composer) {
                    await composer.schedule();
                } else {
                    await accessor.get(IScheduledChatsService).scheduleChatInput(widget);
                }
            } catch (error) {
                if (!isCancellationError(error)) {
                    notificationService.error(toErrorMessage(error));
                }
            }
        }
    }
}

registerAction2(SendLaterAction);

// Register before restoration: adding a factory later does not refresh existing toolbars.
registerWorkbenchContribution2(
    SharedChatInputComposerContribution.ID,
    SharedChatInputComposerContribution,
    WorkbenchPhase.BlockRestore
);
