/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';

import { IAgentSession } from '../../../../src/contrib/chat/browser/agentSessions/agentSessionsModel.js';
import { IAgentSessionsService } from '../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import {
    EditorChatUsageContribution,
    EditorChatUsageTracker,
    hasOtherEditorSessionInProgress,
    IEditorChatUsageChannel
} from '../../../../src/contrib/chat/browser/editorChatUsage.contribution.js';
import {
    IChatRequestAcceptedEvent,
    IChatService
} from '../../../../src/contrib/chat/common/chatService/chatService.js';
import { ChatSessionStatus } from '../../../../src/contrib/chat/common/chatSessionsService.js';
import { EditorChatUsage } from '../../../../src/contrib/chat/common/editorChatUsage.js';
import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { TestLifecycleService } from '../../../common/workbenchTestServices.js';

suite('EditorChatUsageTracker', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    type Message = Parameters<IEditorChatUsageChannel['postData']>[0];

    function createChannels() {
        const peers = new Set<TestChannel>();
        class TestChannel extends Disposable implements IEditorChatUsageChannel {
            readonly emitter = this._register(new Emitter<Message>());
            readonly onDidReceiveData = this.emitter.event;
            constructor() {
                super();
                peers.add(this);
                this._register(toDisposable(() => peers.delete(this)));
            }
            postData(message: Message): void {
                for (const peer of peers) {
                    if (peer !== this) {
                        peer.emitter.fire(message);
                    }
                }
            }
        }
        return () => disposables.add(new TestChannel());
    }

    test('overlap detection includes waiting sessions and excludes completed, failed, and the submitting session', () => {
        const current = URI.parse('local:/current');
        const other = URI.parse('local:/other');
        const results = [
            ChatSessionStatus.InProgress,
            ChatSessionStatus.NeedsInput,
            ChatSessionStatus.Completed,
            ChatSessionStatus.Failed
        ].map((status) => ({
            other: hasOtherEditorSessionInProgress(
                current,
                [],
                [upcastPartial<IAgentSession>({ resource: other, status })]
            ),
            same: hasOtherEditorSessionInProgress(
                current,
                [],
                [upcastPartial<IAgentSession>({ resource: current, status })]
            )
        }));
        assert.deepStrictEqual(results, [
            { other: true, same: false },
            { other: true, same: false },
            { other: false, same: false },
            { other: false, same: false }
        ]);
    });

    test('separates same-window and other-window overlap and ignores the submitting session', async () => {
        await runWithFakedTimers({ useFakeTimers: true, startTime: 10_000 }, async () => {
            const storage = disposables.add(new InMemoryStorageService());
            const submissions = disposables.add(new Emitter<IChatRequestAcceptedEvent>());
            const lifecycle = disposables.add(new TestLifecycleService());
            const channel = createChannels();
            let sameWindowBusy = false;
            const otherResource = URI.parse('local:/other');
            const otherChannel = channel();
            const waitingSession = upcastPartial<IAgentSession>({
                resource: otherResource,
                status: ChatSessionStatus.NeedsInput
            });
            disposables.add(
                new EditorChatUsageTracker(
                    otherChannel,
                    (resource) => hasOtherEditorSessionInProgress(resource, [], [waitingSession]),
                    Event.None,
                    storage,
                    lifecycle,
                    new NullLogService()
                )
            );
            disposables.add(
                new EditorChatUsageTracker(
                    channel(),
                    (resource) => hasOtherEditorSessionInProgress(resource, [], sameWindowBusy ? [waitingSession] : []),
                    submissions.event,
                    storage,
                    lifecycle,
                    new NullLogService()
                )
            );
            const send = async (resource: URI, isNewSession = false) => {
                submissions.fire({ chatSessionResource: resource, isNewSession });
                await timeout(250);
            };
            await send(URI.parse('local:/current'), true);
            sameWindowBusy = true;
            await send(URI.parse('local:/current'));
            await send(otherResource);
            otherChannel.dispose();
            sameWindowBusy = false;
            await send(URI.parse('local:/current'));
            assert.deepStrictEqual(new EditorChatUsage(storage).getTelemetry(), {
                editorSessionsByProvider: '{"local":1}',
                editorMessages: 4,
                editorMessagesWithOtherSessionInProgress: 1,
                editorMessagesWithOtherSessionInProgressAcrossWindows: 2,
                editorLastMessageSecondsAgo: 0
            });
        });
    });

    test('Agents windows do not register a submission listener or contribute running sessions', () => {
        const storage = disposables.add(new InMemoryStorageService());
        disposables.add(
            new EditorChatUsageContribution(
                new (class extends mock<IWorkbenchEnvironmentService>() {
                    override readonly isSessionsWindow = true;
                })(),
                new (class extends mock<IChatService>() {})(),
                new (class extends mock<IAgentSessionsService>() {})(),
                storage,
                disposables.add(new TestLifecycleService()),
                new NullLogService()
            )
        );
        assert.strictEqual(new EditorChatUsage(storage).getTelemetry().editorMessages, 0);
    });
});
