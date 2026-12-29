/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyValue, IContext } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';

import { FocusedViewContext } from '../../../../../src/common/contextkeys.js';
import { ACTION_ID_OPEN_CHAT } from '../../../../../src/contrib/chat/browser/actions/chatActions.js';
import {
    NEW_CHAT_ICON_VARIANTS,
    NewChatAction,
    newChatIconVariantAction
} from '../../../../../src/contrib/chat/browser/actions/chatNewActions.js';
import { ChatViewId } from '../../../../../src/contrib/chat/browser/chat.js';
import { IChatViewHostService } from '../../../../../src/contrib/chat/browser/chatViewHost.js';
import { ChatContextKeys } from '../../../../../src/contrib/chat/common/actions/chatContextKeys.js';
import { ChatAgentLocation } from '../../../../../src/contrib/chat/common/constants.js';

function context(values: Record<string, ContextKeyValue>): IContext {
    return { getValue: <T extends ContextKeyValue>(key: string) => values[key] as T | undefined };
}

suite('Chat new actions', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('Ctrl+N opens a new editor from a chat editor without clearing the current chat', () => {
        const action = new NewChatAction();
        const keybinding = Array.isArray(action.desc.keybinding) ? action.desc.keybinding[0] : action.desc.keybinding;
        assert.ok(keybinding?.when);

        const chatContext = {
            [ChatContextKeys.enabled.key]: true,
            [ChatContextKeys.inChatSession.key]: true,
            [ChatContextKeys.location.key]: ChatAgentLocation.Chat
        };
        const chatViewContext = context({ ...chatContext, [ChatContextKeys.inChatEditor.key]: false });
        const chatEditorContext = context({ ...chatContext, [ChatContextKeys.inChatEditor.key]: true });
        const sessionsListContext = context({
            [ChatContextKeys.enabled.key]: true,
            [FocusedViewContext.key]: ChatViewId,
            [ChatContextKeys.chatViewNewChatsOpenInEditor.key]: true
        });

        assert.deepStrictEqual(
            {
                primary: keybinding.primary,
                newChatInView: keybinding.when.evaluate(chatViewContext),
                newChatInEditor: keybinding.when.evaluate(chatEditorContext),
                newChatInSessionsList:
                    action.desc.precondition?.evaluate(sessionsListContext) &&
                    keybinding.when.evaluate(sessionsListContext)
            },
            {
                primary: KeyMod.CtrlCmd | KeyCode.KeyN,
                newChatInView: true,
                newChatInEditor: false,
                newChatInSessionsList: true
            }
        );
    });

    test('New Chat of every icon lets the host that replaces the Chat view start the new chat', async () => {
        let started = 0;
        const accessor = upcastPartial<ServicesAccessor>({
            get: <T>(id: unknown) => {
                assert.ok(id === IChatViewHostService || id === IInstantiationService);
                return {
                    replaced: constObservable(true),
                    newChat: () =>
                        asPromise(() => {
                            started++;
                            return true;
                        })
                } as T;
            }
        });
        for (const action of [
            new NewChatAction(),
            ...NEW_CHAT_ICON_VARIANTS.map((variant) => new (newChatIconVariantAction(variant))())
        ]) {
            await action.run(accessor);
        }

        assert.strictEqual(started, 1 + NEW_CHAT_ICON_VARIANTS.length);
    });

    test('New Chat completes only once the host that replaces the Chat view shows its new chat, so that a prompt that follows goes to it', async () => {
        const shows = new DeferredPromise<boolean>();
        const steps: string[] = [];
        const accessor = upcastPartial<ServicesAccessor>({
            get: <T>() => ({ replaced: constObservable(true), newChat: () => shows.p }) as T
        });

        const run = new NewChatAction().run(accessor).then(() => steps.push('New Chat completes'));
        await timeout(0);
        steps.push('host shows its new chat');
        void shows.complete(true);
        await run;

        assert.deepStrictEqual(steps, ['host shows its new chat', 'New Chat completes']);
    });

    test('without a host that replaces the Chat view, New Chat runs as it always did, without asking the Chat view to start it', async () => {
        const steps: string[] = [];
        const accessor = upcastPartial<ServicesAccessor>({
            get: <T>(id: unknown) =>
                (id === IChatViewHostService
                    ? {
                          replaced: constObservable(false),
                          newChatsOpenInEditor: constObservable(false),
                          chatsOpenElsewhere: constObservable(false),
                          newChat: () =>
                              asPromise(() => {
                                  steps.push('Chat view host asked');
                                  return true;
                              })
                      }
                    : {
                          invokeFunction: () => {
                              steps.push('New Chat runs');
                          }
                      }) as T
        });

        await new NewChatAction().run(accessor);

        assert.deepStrictEqual(steps, ['New Chat runs']);
    });

    test('a legacy host can still open its own composer when chats open elsewhere', async () => {
        const steps: string[] = [];
        const accessor = upcastPartial<ServicesAccessor>({
            get: <T>(id: unknown) =>
                (id === IChatViewHostService
                    ? {
                          replaced: constObservable(false),
                          newChatsOpenInEditor: constObservable(false),
                          chatsOpenElsewhere: constObservable(true),
                          newChat: (_target: unknown, options?: { ownChat?: boolean }) =>
                              asPromise(() => {
                                  steps.push(`Chat view host asked for ${options?.ownChat ? 'its own' : 'a'} new chat`);
                                  return true;
                              })
                      }
                    : {
                          invokeFunction: () => {
                              steps.push('New Chat runs');
                          }
                      }) as T
        });

        await new NewChatAction().run(accessor);

        assert.deepStrictEqual(steps, ['Chat view host asked for its own new chat']);
    });

    test('New Chat of every icon invokes New Chat Editor in Editor Area', async () => {
        const commands: string[] = [];
        const accessor = upcastPartial<ServicesAccessor>({
            get: <T>(id: unknown) => {
                if (id === ICommandService) {
                    return {
                        executeCommand: (command: string) =>
                            asPromise(() => {
                                commands.push(command);
                            })
                    } as T;
                }
                assert.ok(id === IChatViewHostService || id === IInstantiationService);
                return { replaced: constObservable(false), newChatsOpenInEditor: constObservable(true) } as T;
            }
        });
        const actions = [
            new NewChatAction(),
            ...NEW_CHAT_ICON_VARIANTS.map((variant) => new (newChatIconVariantAction(variant))())
        ];
        for (const action of actions) {
            await action.run(accessor);
            await action.run(accessor, {
                $mid: MarshalledId.ChatViewContext,
                sessionResource: URI.parse('test:/current-chat')
            });
        }
        assert.deepStrictEqual(
            commands,
            actions.flatMap(() => [ACTION_ID_OPEN_CHAT, ACTION_ID_OPEN_CHAT])
        );
    });
});
