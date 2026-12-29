/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { AgentSessionHoverWidget } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionHoverWidget.js';
import { AgentSessionProviders } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessions.js';
import {
    AgentSessionStatus,
    IAgentSession,
    IAgentSessionsModel
} from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsModel.js';
import { IAgentSessionsService } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import { IChatService } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';

suite('AgentSessionHoverWidget', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const provider of [
        {
            type: 'remote-cloudsandbox__environment-copilot',
            label: 'Cloud',
            icon: Codicon.cloud,
            expectedIcon: 'cloud'
        },
        { type: 'remote-workstation-copilot', label: 'Workstation', icon: Codicon.remote, expectedIcon: 'remote' },
        {
            type: AgentSessionProviders.Background,
            label: 'Copilot CLI',
            icon: Codicon.worktree,
            expectedIcon: 'copilot'
        },
        { type: AgentSessionProviders.Local, label: 'Local', icon: Codicon.vm, expectedIcon: 'vm' }
    ]) {
        test(`preserves ${provider.label} identity in the header and unloaded-history fallback`, async () => {
            const session = upcastPartial<IAgentSession>({
                providerType: provider.type,
                providerLabel: provider.label,
                icon: provider.icon,
                resource: URI.parse(`${provider.type}:/session`),
                label: 'Conversation',
                status: AgentSessionStatus.Completed,
                timing: { created: Date.now(), lastRequestStarted: undefined, lastRequestEnded: undefined },
                isArchived: () => false
            });
            const instantiationService = workbenchInstantiationService(undefined, store);
            instantiationService.stub(IAgentSessionsService, {
                model: upcastPartial<IAgentSessionsModel>({ observeSession: () => constObservable(session) })
            });
            instantiationService.stub(IChatService, { acquireOrLoadSession: () => Promise.resolve(undefined) });
            const widget = store.add(instantiationService.createInstance(AgentSessionHoverWidget, session));
            const details = widget.domNode.querySelector('.agent-session-hover-details');
            const header = {
                label: details?.querySelector('span:not(.codicon)')?.textContent,
                icon: !!details?.querySelector(`.codicon-${provider.expectedIcon}`)
            };
            widget.onRendered();
            await timeout(0);
            assert.deepStrictEqual(
                {
                    header,
                    fallback: widget.domNode.textContent?.includes(`$(${provider.expectedIcon}) ${provider.label}`)
                },
                { header: { label: provider.label, icon: true }, fallback: true }
            );
        });
    }
});
