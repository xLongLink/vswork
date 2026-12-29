/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationError } from '@vswork/core/common/errors.js';
import { decodeKeybinding } from '@vswork/core/common/keybindings.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { OS } from '@vswork/core/common/platform.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { isIMenuItem, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { IContext } from '@vswork/platform/contextkey/common/contextkey.js';
import { KeybindingsRegistry } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IsSessionsWindowContext } from '@vswork/workbench/common/contextkeys.js';
import { IChatWidget, IChatWidgetService } from '@vswork/workbench/contrib/chat/browser/chat.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { SharedChatInputComposer } from '@vswork/workbench/contrib/sessions/browser/chat/sharedChatInputComposer.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { IScheduledChatsService } from '@vswork/workbench/contrib/sessions/browser/scheduledChatsService.js';
import { SessionsGrouping } from '@vswork/workbench/contrib/sessions/browser/views/sessionsListCommon.js';
import { SessionsViewGroupingContext } from '@vswork/workbench/contrib/sessions/browser/views/sessionsView.js';
import {
    ChatInputCanScheduleContext,
    ChatInputSupportsBackgroundContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { SEND_IN_BACKGROUND_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import {
    SESSIONS_LIST_INBOX_ENABLED_SETTING,
    SESSIONS_SEND_LATER_ENABLED_SETTING
} from '@vswork/workbench/contrib/sessions/common/sessionConfig.js';
import { stub } from 'sinon';

import {
    SendInBackgroundAction,
    SendLaterAction
} from '../../../../src/contrib/chat/browser/sharedChatInputComposer.contribution.js';

suite('Send Later input actions', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('reports scheduling errors at the action boundary but ignores cancellation', async () => {
        const instantiation = store.add(new TestInstantiationService());
        const widget = upcastPartial<IChatWidget>({});
        const messages: string[] = [];
        let failure = new Error('Host unavailable');
        instantiation.stub(INotificationService, {
            error: (message) => {
                messages.push(String(message));
            }
        });
        instantiation.stub(IScheduledChatsService, {
            scheduleChatInput: () =>
                asPromise(() => {
                    throw failure;
                })
        });
        const action = new SendLaterAction();
        await instantiation.invokeFunction((accessor) => action.run(accessor, { widget }));
        failure = new CancellationError();
        await instantiation.invokeFunction((accessor) => action.run(accessor, { widget }));
        assert.deepStrictEqual(messages, ['Host unavailable']);
    });

    test('contributes to the shared send dropdown, not the new-session toolbar, behind live gates', () => {
        const item = MenuRegistry.getMenuItems(MenuId.ChatExecuteSecondary).find(
            (item) => isIMenuItem(item) && item.command.id === 'sessions.sendLater'
        );
        assert.ok(item && isIMenuItem(item));
        const values: Record<string, boolean> = {
            [IsSessionsWindowContext.key]: true,
            [ChatContextKeys.enabled.key]: true,
            [ChatInputCanScheduleContext.key]: true,
            [`config.${SESSIONS_SEND_LATER_ENABLED_SETTING}`]: true
        };
        const matches = (overrides: Record<string, boolean> = {}) =>
            item.when?.evaluate({ getValue: <T>(key: string) => ({ ...values, ...overrides })[key] as T | undefined });
        assert.deepStrictEqual(
            {
                enabled: matches(),
                off: matches({ [`config.${SESSIONS_SEND_LATER_ENABLED_SETTING}`]: false }),
                aiHidden: matches({ [ChatContextKeys.enabled.key]: false }),
                editor: matches({ [IsSessionsWindowContext.key]: false }),
                unsupported: matches({ [ChatInputCanScheduleContext.key]: false }),
                editingInline: matches({ [ChatContextKeys.currentlyEditing.key]: true }),
                editingInput: matches({ [ChatContextKeys.currentlyEditingInput.key]: true }),
                toolbar: MenuRegistry.getMenuItems(Menus.NewSessionChatInputToolbar).some(
                    (item) => isIMenuItem(item) && item.command.id === 'sessions.sendLater'
                )
            },
            {
                enabled: true,
                off: false,
                aiHidden: false,
                editor: false,
                unsupported: false,
                editingInline: false,
                editingInput: false,
                toolbar: false
            }
        );
    });

    test('routes new-session and existing-chat dropdown actions to the originating input, not another focused chat', async () => {
        const instantiation = store.add(new TestInstantiationService());
        const fresh = upcastPartial<IChatWidget>({});
        const existing = upcastPartial<IChatWidget>({});
        const focused = upcastPartial<IChatWidget>({});
        const scheduled: IChatWidget[] = [];
        const lookup = stub(SharedChatInputComposer, 'getBackgroundComposer').callsFake((widget) =>
            widget === fresh
                ? upcastPartial<SharedChatInputComposer>({
                      schedule: () =>
                          asPromise(() => {
                              scheduled.push(fresh);
                          })
                  })
                : undefined
        );
        instantiation.stub(IChatWidgetService, { lastFocusedWidget: focused });
        instantiation.stub(IScheduledChatsService, {
            scheduleChatInput: (widget) =>
                asPromise(() => {
                    scheduled.push(widget);
                })
        });
        instantiation.stub(INotificationService, { error: () => assert.fail('Scheduling should succeed') });
        try {
            const action = new SendLaterAction();
            await instantiation.invokeFunction((accessor) => action.run(accessor, { widget: fresh }));
            await instantiation.invokeFunction((accessor) => action.run(accessor, { widget: existing }));
            await instantiation.invokeFunction((accessor) => action.run(accessor));
            assert.deepStrictEqual(scheduled, [fresh, existing, focused]);
        } finally {
            lookup.restore();
        }
    });
});

suite('Send in Background', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const { label, modifier } of [
        { label: 'Alt', modifier: KeyMod.Alt },
        { label: 'Cmd/Ctrl', modifier: KeyMod.CtrlCmd }
    ]) {
        test(`${label}+Enter applies only to a sendable background-capable composer input in the Agents window`, () => {
            const keybinding = decodeKeybinding(modifier | KeyCode.Enter, OS)!;
            const rule = KeybindingsRegistry.getDefaultKeybindings().find(
                (item) =>
                    item.command === SEND_IN_BACKGROUND_COMMAND_ID &&
                    item.keybinding?.getHashCode() === keybinding.getHashCode()
            );
            const when = rule?.when;
            assert.ok(when);
            const values: Record<string, boolean | string> = {
                [IsSessionsWindowContext.key]: true,
                [ChatContextKeys.enabled.key]: true,
                [ChatContextKeys.inChatInput.key]: true,
                [ChatInputSupportsBackgroundContext.key]: true,
                [ChatContextKeys.inputHasSendableContent.key]: true,
                [ChatContextKeys.inputBlocked.key]: false,
                [ChatContextKeys.chatSessionOptionsValid.key]: true,
                [SessionsViewGroupingContext.key]: SessionsGrouping.Inbox,
                [`config.${SESSIONS_LIST_INBOX_ENABLED_SETTING}`]: false
            };
            const matches = (overrides: Record<string, boolean | string> = {}) => {
                const context: IContext = {
                    getValue: <T>(key: string) => ({ ...values, ...overrides })[key] as T | undefined
                };
                return when.evaluate(context);
            };
            assert.deepStrictEqual(
                {
                    composer: matches(),
                    regularWindow: matches({ [IsSessionsWindowContext.key]: false }),
                    aiDisabled: matches({ [ChatContextKeys.enabled.key]: false }),
                    toolbar: matches({ [ChatContextKeys.inChatInput.key]: false }),
                    existingChat: matches({ [ChatInputSupportsBackgroundContext.key]: false }),
                    empty: matches({ [ChatContextKeys.inputHasSendableContent.key]: false }),
                    blocked: matches({ [ChatContextKeys.inputBlocked.key]: true }),
                    invalidOptions: matches({ [ChatContextKeys.chatSessionOptionsValid.key]: false }),
                    workspaceGrouping: matches({
                        [SessionsViewGroupingContext.key]: SessionsGrouping.Workspace,
                        [`config.${SESSIONS_LIST_INBOX_ENABLED_SETTING}`]: true
                    })
                },
                {
                    composer: true,
                    regularWindow: false,
                    aiDisabled: false,
                    toolbar: false,
                    existingChat: false,
                    empty: false,
                    blocked: false,
                    invalidOptions: false,
                    workspaceGrouping: modifier === KeyMod.Alt
                }
            );
        });
    }

    test('routes to the originating composer or the last-focused widget, and ignores ordinary chat widgets', async () => {
        const instantiation = store.add(new TestInstantiationService());
        const focused = upcastPartial<IChatWidget>({});
        const explicit = upcastPartial<IChatWidget>({});
        const ordinary = upcastPartial<IChatWidget>({});
        const sends: { widget: IChatWidget; background: boolean | undefined }[] = [];
        const lookup = stub(SharedChatInputComposer, 'getBackgroundComposer').callsFake((widget) =>
            widget === ordinary
                ? undefined
                : upcastPartial<SharedChatInputComposer>({
                      submit: (background) =>
                          asPromise(() => {
                              sends.push({ widget, background });
                              return true;
                          })
                  })
        );
        instantiation.stub(IChatWidgetService, { lastFocusedWidget: focused });
        try {
            const action = new SendInBackgroundAction();
            await instantiation.invokeFunction((accessor) => action.run(accessor));
            await instantiation.invokeFunction((accessor) => action.run(accessor, { widget: explicit }));
            await instantiation.invokeFunction((accessor) => action.run(accessor, { widget: ordinary }));
            assert.deepStrictEqual(sends, [
                { widget: focused, background: true },
                { widget: explicit, background: true }
            ]);
        } finally {
            lookup.restore();
        }
    });
});
