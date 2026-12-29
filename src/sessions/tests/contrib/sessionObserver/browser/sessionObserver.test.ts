/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IChatSessionAttentionService } from '@vswork/workbench/contrib/chat/common/sessionObserver/chatSessionObserver.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { IChat, ISession } from '@vswork/workbench/services/sessions/common/session.js';

import { SessionAttentionOpenerContribution } from '../../../../src/contrib/sessionObserver/browser/sessionObserver.contribution.js';

suite('Agents session attention opener', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('opens attention notifications in the sessions grid and selects a peer chat', async () => {
        const parent = URI.parse('agent-host-copilot:/parent');
        const peer = URI.parse('agent-host-copilot:/parent#peer');
        const session = upcastPartial<ISession>({ resource: parent });
        const chat = upcastPartial<IChat>({ resource: peer });
        const calls: string[] = [];
        let open: ((resource: URI) => Promise<void>) | undefined;
        store.add(
            new SessionAttentionOpenerContribution(
                upcastPartial<ISessionsManagementService>({
                    getSessionForChatResource: (resource) =>
                        resource.toString() === peer.toString() ? { session, chat } : undefined
                }),
                upcastPartial<ISessionsService>({
                    openChat: (target, resource) =>
                        asPromise(() => {
                            calls.push(`chat:${target.resource.toString()}:${resource.toString()}`);
                        }),
                    openSession: (resource) =>
                        asPromise(() => {
                            calls.push(`session:${resource.toString()}`);
                        })
                }),
                upcastPartial<IChatSessionAttentionService>({
                    registerSessionOpener: (opener) => {
                        open = opener;
                        return {
                            dispose() {
                                open = undefined;
                            }
                        };
                    }
                })
            )
        );
        assert.ok(open);
        await open(parent);
        await open(peer);
        assert.deepStrictEqual(calls, [`session:${parent.toString()}`, `chat:${parent.toString()}:${peer.toString()}`]);
    });
});
