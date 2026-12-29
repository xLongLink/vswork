/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { type IAgentConnection } from '@vswork/agents/common/agentService.js';
import type { IActiveSubscriptionInfo, IAgentSubscription } from '@vswork/agents/common/state/agentSubscription.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { AgentSession, type IAgentSessionMetadata } from '@vswork/platform/agentHost/common/agent.js';
import {
    buildChatUri,
    buildDefaultChatUri,
    type ComponentToState,
    type SessionState,
    SessionStatus,
    StateComponents
} from '@vswork/platform/agentHost/common/state/sessionState.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import {
    AGENT_HOST_CHAT_OWNER_TIMEOUT_MS,
    resolveAgentHostChatOwner
} from '../../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostChatOwner.js';
import {
    ChatAttachmentWidgetRegistry,
    IChatAttachmentWidgetInstance
} from '../../../../../src/contrib/chat/browser/attachments/chatAttachmentWidgetRegistry.js';
import {
    createChatReferenceVariableEntry,
    IChatRequestVariableEntry
} from '../../../../../src/contrib/chat/common/attachments/chatVariableEntries.js';

suite('ChatReferenceAttachment', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    // A chat-reference entry's `value` is the opaque **backend** chat URI
    // (`ahp-chat://...`), identical to what `MessageChatAttachment.resource`
    // carries on the wire.
    const backendSession = AgentSession.uri('claude', 'abc123');
    const backendDefaultChat = URI.parse(buildDefaultChatUri(backendSession));

    function createFakeWidget(): IChatAttachmentWidgetInstance {
        return { element: {} as HTMLElement, onDidDelete: Event.None, onDidOpen: Event.None, dispose: () => {} };
    }

    test('registry selects the chat-reference widget for a chat-reference entry only', () => {
        const registry = new ChatAttachmentWidgetRegistry();
        const fake = createFakeWidget();
        const disposable = registry.registerFactory('chatReference', () => fake);

        const chatReferenceEntry = createChatReferenceVariableEntry(backendDefaultChat, 'turn-1', 'My Chat');
        const genericEntry: IChatRequestVariableEntry = { kind: 'generic', id: 'other', name: 'other', value: 'v' };

        assert.deepStrictEqual(
            {
                chatReferenceMatched:
                    registry.createWidget(
                        chatReferenceEntry,
                        { shouldFocusClearButton: false, supportsDeletion: false },
                        {} as HTMLElement,
                        undefined
                    ) === fake,
                genericMatched:
                    registry.createWidget(
                        genericEntry,
                        { shouldFocusClearButton: false, supportsDeletion: false },
                        {} as HTMLElement,
                        undefined
                    ) === fake
            },
            { chatReferenceMatched: true, genericMatched: false }
        );

        disposable.dispose();
    });

    suite('resolveAgentHostChatOwner', () => {
        const encoded = 'copilotcli:/encoded';
        const peer = buildChatUri(encoded, 'peer');
        const defaultChat = buildDefaultChatUri(encoded);
        const subscribedChat = buildChatUri(encoded, 'subscribed');
        const authority = 'remote.example__1';

        class FakeConnection extends mock<IAgentConnection>() {
            constructor(
                private readonly _sessions: readonly IAgentSessionMetadata[],
                private readonly _subscribed?: { readonly session: string; readonly state: SessionState }
            ) {
                super();
            }
            override getActiveSubscriptions(): readonly IActiveSubscriptionInfo[] {
                return this._subscribed
                    ? [
                          {
                              resource: URI.parse(this._subscribed.session),
                              kind: StateComponents.Session,
                              refCount: 1,
                              holders: [],
                              status: 'snapshot'
                          }
                      ]
                    : [];
            }
            override getSubscriptionUnmanaged<T extends StateComponents>():
                IAgentSubscription<ComponentToState[T]> | undefined {
                const state = this._subscribed?.state;
                return (
                    state &&
                    upcastPartial<IAgentSubscription<ComponentToState[T]>>({ value: state as ComponentToState[T] })
                );
            }
            override listSessions(): Promise<IAgentSessionMetadata[]> {
                return asPromise(() => {
                    return [...this._sessions];
                });
            }
        }
        class TraceLog extends NullLogService {
            readonly traces: string[] = [];
            override trace(message: string): void {
                this.traces.push(message);
            }
        }

        test('resolves owners on the given connection from held state, then its session records, never from the chat URI', async () => {
            const connection = new FakeConnection(
                [
                    {
                        session: URI.parse('copilotcli:/record-owner'),
                        startTime: 0,
                        modifiedTime: 0,
                        chats: [
                            { chat: URI.parse(defaultChat), kind: 'default' },
                            { chat: URI.parse(peer), kind: 'peer' }
                        ]
                    }
                ],
                {
                    session: 'copilotcli:/subscribed-owner',
                    state: upcastPartial<SessionState>({
                        defaultChat: buildDefaultChatUri('copilotcli:/subscribed-owner'),
                        chats: [{ resource: subscribedChat, title: '', status: SessionStatus.Idle, modifiedAt: '' }]
                    })
                }
            );
            const owner = async (chat: string) => {
                const resolved = await resolveAgentHostChatOwner(
                    URI.parse(chat),
                    connection,
                    authority,
                    new NullLogService(),
                    AGENT_HOST_CHAT_OWNER_TIMEOUT_MS
                );
                return (
                    resolved && {
                        session: resolved.session.toString(),
                        defaultChat: resolved.defaultChat,
                        connectionAuthority: resolved.connectionAuthority
                    }
                );
            };

            assert.deepStrictEqual(
                {
                    peer: await owner(peer),
                    default: await owner(defaultChat),
                    subscribed: await owner(subscribedChat),
                    unknown: await owner(buildChatUri(encoded, 'unknown')),
                    // A legacy reference holding a bare session URI opens that session.
                    bareSession: await owner('copilotcli:/bare-session')
                },
                {
                    peer: { session: 'copilotcli:/record-owner', defaultChat, connectionAuthority: authority },
                    default: { session: 'copilotcli:/record-owner', defaultChat, connectionAuthority: authority },
                    subscribed: {
                        session: 'copilotcli:/subscribed-owner',
                        defaultChat: buildDefaultChatUri('copilotcli:/subscribed-owner'),
                        connectionAuthority: authority
                    },
                    unknown: undefined,
                    bareSession: {
                        session: 'copilotcli:/bare-session',
                        defaultChat: undefined,
                        connectionAuthority: authority
                    }
                }
            );
        });

        test('gives up on a connection that fails or does not list its sessions in time', async () => {
            const stalled = new FakeConnection([]);
            stalled.listSessions = () => new Promise<IAgentSessionMetadata[]>(() => {});
            const failing = new FakeConnection([]);
            failing.listSessions = () => {
                return Promise.reject(new Error('host unavailable'));
            };
            const log = new TraceLog();

            assert.deepStrictEqual(
                {
                    stalled: await resolveAgentHostChatOwner(URI.parse(peer), stalled, 'stalled', log, 20),
                    failing: await resolveAgentHostChatOwner(URI.parse(peer), failing, 'failing', log, 20),
                    traces: log.traces.map((trace) => trace.replace(/^\[AgentHostChatOwner\] (\S+) .*$/, '$1'))
                },
                { stalled: undefined, failing: undefined, traces: ['stalled', 'failing'] }
            );
        });
    });
});
