/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { openSessionByResource } from '@vswork/workbench/contrib/chat/browser/agentSessions/agentSessionsOpener.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { ISession } from '@vswork/workbench/services/sessions/common/session.js';

import { SessionsOpenerParticipantContribution } from '../../../../src/contrib/chat/browser/sessionsOpenerParticipant.js';

suite('SessionsOpenerParticipant', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('opens a sessions-layer resource without a legacy agent session', async () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(ILogService, new NullLogService());
        const resource = URI.parse('agent-host-copilotcli://provider/session');
        const session = upcastPartial<ISession>({ resource });
        instantiationService.stub(
            ISessionsManagementService,
            upcastPartial<ISessionsManagementService>({ getSession: () => session })
        );
        let opened: { resource: URI; preserveFocus: boolean | undefined } | undefined;
        instantiationService.stub(
            ISessionsService,
            upcastPartial<ISessionsService>({
                openSession: (candidate, options) =>
                    asPromise(() => {
                        opened = { resource: candidate, preserveFocus: options?.preserveFocus };
                    })
            })
        );
        const contribution = new SessionsOpenerParticipantContribution();

        try {
            await instantiationService.invokeFunction(openSessionByResource, resource, {
                editorOptions: { preserveFocus: true }
            });
        } finally {
            contribution.dispose();
        }

        assert.deepStrictEqual(opened, { resource, preserveFocus: true });
    });
});
