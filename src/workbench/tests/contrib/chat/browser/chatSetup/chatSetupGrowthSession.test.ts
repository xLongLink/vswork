/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { AgentSessionProviders } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessions.js';
import { IAgentSession } from '../../../../../src/contrib/chat/browser/agentSessions/agentSessionsModel.js';
import { IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import {
    GrowthSessionController,
    GrowthSessionOpenerParticipant
} from '../../../../../src/contrib/chat/browser/chatSetup/chatSetupGrowthSession.js';
import { ChatSessionStatus } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import { ILifecycleService } from '../../../../../src/services/lifecycle/common/lifecycle.js';
import { TestLifecycleService, workbenchInstantiationService } from '../../../../browser/workbenchTestServices.js';
import { MockChatWidgetService } from '../widget/mockChatWidget.js';

class TestMockChatWidgetService extends MockChatWidgetService {
    private readonly _onDidAddWidget = new Emitter<IChatWidget>();
    override readonly onDidAddWidget = this._onDidAddWidget.event;

    fireDidAddWidget(): void {
        this._onDidAddWidget.fire(undefined!);
    }

    dispose(): void {
        this._onDidAddWidget.dispose();
    }
}

suite('GrowthSessionController', () => {
    const disposables = new DisposableStore();
    let instantiationService: TestInstantiationService;
    let mockWidgetService: TestMockChatWidgetService;

    setup(() => {
        instantiationService = disposables.add(workbenchInstantiationService(undefined, disposables));
        mockWidgetService = new TestMockChatWidgetService();
        disposables.add({ dispose: () => mockWidgetService.dispose() });
        const mockLifecycleService = disposables.add(new TestLifecycleService());
        instantiationService.stub(IChatWidgetService, mockWidgetService);
        instantiationService.stub(ILifecycleService, mockLifecycleService);
    });

    teardown(() => {
        disposables.clear();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test('should return a single NeedsInput session item', () => {
        const controller = disposables.add(instantiationService.createInstance(GrowthSessionController));

        const items = controller.items;
        assert.strictEqual(items.length, 1);
        assert.strictEqual(items[0].status, ChatSessionStatus.NeedsInput);
        assert.strictEqual(items[0].label, 'Try Copilot');
        assert.ok(items[0].resource.scheme === AgentSessionProviders.Growth);
    });

    test('should return empty items after dismiss', async () => {
        const controller = disposables.add(instantiationService.createInstance(GrowthSessionController));
        assert.strictEqual(controller.items.length, 1);

        // Allow the lifecycle.when() promise to resolve and register the listener
        await new Promise<void>((r) => {
            setTimeout(r, 0);
        });

        // Fire widget add — should dismiss
        mockWidgetService.fireDidAddWidget();
        assert.strictEqual(controller.items.length, 0);
    });

    test('should fire onDidChangeChatSessionItems on dismiss', async () => {
        const controller = disposables.add(instantiationService.createInstance(GrowthSessionController));

        let fired = false;
        disposables.add(
            controller.onDidChangeChatSessionItems(() => {
                fired = true;
            })
        );

        await new Promise<void>((r) => {
            setTimeout(r, 0);
        });

        mockWidgetService.fireDidAddWidget();
        assert.strictEqual(fired, true);
    });

    test('should not fire onDidChangeChatSessionItems twice', async () => {
        const controller = disposables.add(instantiationService.createInstance(GrowthSessionController));

        let fireCount = 0;
        disposables.add(
            controller.onDidChangeChatSessionItems(() => {
                fireCount++;
            })
        );

        await new Promise<void>((r) => {
            setTimeout(r, 0);
        });

        mockWidgetService.fireDidAddWidget();
        mockWidgetService.fireDidAddWidget();
        assert.strictEqual(fireCount, 1);
    });

    test('refresh is a no-op', async () => {
        const controller = disposables.add(instantiationService.createInstance(GrowthSessionController));
        await controller.refresh();
        assert.strictEqual(controller.items.length, 1);
    });
});

suite('GrowthSessionOpenerParticipant', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('should return false for non-Growth sessions', async () => {
        const participant = new GrowthSessionOpenerParticipant();
        const session: IAgentSession = {
            providerType: AgentSessionProviders.Local,
            providerLabel: 'Local',
            resource: URI.parse('local://session-1'),
            status: ChatSessionStatus.Completed,
            label: 'Test Session',
            icon: Codicon.vm,
            timing: { created: Date.now(), lastRequestStarted: undefined, lastRequestEnded: undefined },
            isArchived: () => false,
            setArchived: () => {},
            isPinned: () => false,
            setPinned: () => {},
            isRead: () => true,
            isMarkedUnread: () => false,
            setRead: () => {}
        };

        // The participant checks providerType before touching the accessor,
        // so a stub accessor is sufficient for this test path.
        const stubAccessor = { get: () => undefined } as unknown as ServicesAccessor;
        const result = await participant.handleOpenSession(stubAccessor, session);
        assert.strictEqual(result, false);
    });
});
