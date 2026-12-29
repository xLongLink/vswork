/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IViewDescriptorService } from '../../../../src/common/views.js';
import { ChatViewId } from '../../../../src/contrib/chat/browser/chat.js';
import { IChatViewHost, IChatViewHostService } from '../../../../src/contrib/chat/browser/chatViewHost.js';
import { ChatWidget } from '../../../../src/contrib/chat/browser/widget/chatWidget.js';
import { ChatViewHostService } from '../../../../src/contrib/chat/browser/widgetHosts/viewPane/chatViewHostService.js';
import { ChatViewPane } from '../../../../src/contrib/chat/browser/widgetHosts/viewPane/chatViewPane.js';
import { openPanelChatAndGetWidget } from '../../../../src/contrib/mcp/browser/openPanelChatAndGetWidget.js';
import { IWorkbenchLayoutService } from '../../../../src/services/layout/browser/layoutService.js';
import { IViewsService } from '../../../../src/services/views/common/viewsService.js';
import { stubChatViewHostServiceDependencies } from '../../chat/common/chatViewSessionsListServiceTestUtils.js';

suite('openPanelChatAndGetWidget', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    /** The host service of a workbench whose Chat view shows `chatViewWidget`, where a chat editor opened before it exists. */
    function createService(chatViewWidget: ChatWidget) {
        const calls: string[] = [];
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(
            IViewsService,
            upcastPartial<IViewsService>({
                onDidChangeViewVisibility: Event.None,
                getViewWithId: () => null,
                openView: ((id: string, focus?: boolean) =>
                    asPromise(() => {
                        calls.push(`openView ${id} focus=${focus}`);
                        return upcastPartial<ChatViewPane>({ widget: chatViewWidget });
                    })) as IViewsService['openView']
            })
        );
        instantiationService.stub(IViewDescriptorService, {});
        instantiationService.stub(IWorkbenchLayoutService, {});
        instantiationService.stub(IProgressService, {});
        stubChatViewHostServiceDependencies(instantiationService);
        return {
            service: disposables.add(instantiationService.createInstance(ChatViewHostService)) as IChatViewHostService,
            calls
        };
    }

    test(`returns the Chat view's widget, not a chat editor opened before it`, async () => {
        const chatViewWidget = upcastPartial<ChatWidget>({ viewContext: { viewId: ChatViewId } });
        const { service, calls } = createService(chatViewWidget);
        assert.deepStrictEqual(
            { widget: (await openPanelChatAndGetWidget(service)) === chatViewWidget, calls },
            { widget: true, calls: [`openView ${ChatViewId} focus=true`] }
        );
    });

    test('returns what a host that replaces the Chat view shows, also none, asking it to wait for its widget', async () => {
        const { service, calls } = createService(upcastPartial<ChatWidget>({}));
        const registration = service.register({
            host: upcastPartial<IChatViewHost>({
                reveal: (preserveFocus, options) =>
                    asPromise(() => {
                        calls.push(`reveal preserveFocus=${preserveFocus} waitForWidget=${options?.waitForWidget}`);
                        return undefined;
                    })
            })
        });
        const widget = await openPanelChatAndGetWidget(service);
        registration.dispose();
        assert.deepStrictEqual(
            { widget, calls },
            { widget: undefined, calls: ['reveal preserveFocus=false waitForWidget=true'] }
        );
    });
});
