/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IAgentHostEnablementService } from '@vswork/agents/common/agentHostEnablementService.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { IReference, MutableDisposable, ReferenceCollection } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { mockObject, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { NullManagedSettingsService } from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IViewDescriptorService } from '../../../../../src/common/views.js';
import { registerMoveActions } from '../../../../../src/contrib/chat/browser/actions/chatMoveActions.js';
import {
    ChatViewId,
    ChatViewPaneTarget,
    IChatWidgetService,
    IChatWidgetViewContext,
    IQuickChatService
} from '../../../../../src/contrib/chat/browser/chat.js';
import { IChatViewHostService } from '../../../../../src/contrib/chat/browser/chatViewHost.js';
import { ChatWidget } from '../../../../../src/contrib/chat/browser/widget/chatWidget.js';
import { ChatWidgetService } from '../../../../../src/contrib/chat/browser/widget/chatWidgetService.js';
import { ChatEditorInput } from '../../../../../src/contrib/chat/browser/widgetHosts/editor/chatEditorInput.js';
import { ChatViewPaneHost } from '../../../../../src/contrib/chat/browser/widgetHosts/viewPane/chatViewHostService.js';
import { ChatViewPane } from '../../../../../src/contrib/chat/browser/widgetHosts/viewPane/chatViewPane.js';
import { IChatService } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatSessionsService } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import { ChatAgentLocation } from '../../../../../src/contrib/chat/common/constants.js';
import { ILocalChatAvailabilityService } from '../../../../../src/contrib/chat/common/localChatAvailability.js';
import { IChatModel } from '../../../../../src/contrib/chat/common/model/chatModel.js';
import { LocalChatSessionUri } from '../../../../../src/contrib/chat/common/model/chatUri.js';
import { ChatViewModel } from '../../../../../src/contrib/chat/common/model/chatViewModel.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../../src/services/editor/common/editorGroupsService.js';
import {
    ACTIVE_GROUP,
    AUX_WINDOW_GROUP,
    IEditorService
} from '../../../../../src/services/editor/common/editorService.js';
import { IWorkbenchLayoutService } from '../../../../../src/services/layout/browser/layoutService.js';
import { AccountPolicyGateState } from '../../../../../src/services/policies/common/accountPolicyService.js';
import { IViewsService } from '../../../../../src/services/views/common/viewsService.js';
import { MockChatModel } from '../../common/model/mockChatModel.js';

suite('Chat move actions', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    registerMoveActions();

    function createServices(
        options: {
            failure?: 'clear' | 'open';
            viewContext?: IChatWidgetViewContext;
            editorClose?: 'success' | 'cancel' | 'error';
        } = {}
    ) {
        const resource = LocalChatSessionUri.forSession('moving-session');
        const model = store.add(new MockChatModel(resource));
        let disposalCount = 0;
        const references = new (class extends ReferenceCollection<IChatModel> {
            protected createReferencedObject(): IChatModel {
                return model;
            }
            protected destroyReferencedObject(): void {
                disposalCount++;
            }
        })();
        const sourceRef = store.add(references.acquire(resource.toString()));
        const destinationRef = store.add(new MutableDisposable<IReference<IChatModel>>());
        const error = new Error('Unable to move chat');
        const state = { disposalCountWhenOpening: -1, cleared: false, opened: false };
        const widget = upcastPartial<ChatWidget>({
            location: ChatAgentLocation.Chat,
            viewContext: options.viewContext ?? {},
            viewModel: upcastPartial<ChatViewModel>({ sessionResource: resource, model }),
            getInputState: () => undefined,
            clear() {
                return asPromise(() => {
                    sourceRef.dispose();
                    state.cleared = true;
                    if (options.failure === 'clear') {
                        throw error;
                    }
                });
            },
            onDidFocus: Event.None,
            onDidShow: Event.None,
            onDidHide: Event.None,
            onDidChangeViewModel: Event.None
        });
        const open = () =>
            asPromise(() => {
                state.disposalCountWhenOpening = disposalCount;
                if (options.failure === 'open') {
                    throw error;
                }
                destinationRef.value = references.acquire(resource.toString());
                state.opened = true;
            });
        const view = upcastPartial<ChatViewPane>({
            widget,
            async loadSession() {
                await open();
                return model;
            },
            focusInput() {},
            shownSession: constObservable(undefined),
            reportShown() {}
        });
        const viewsService = upcastPartial<IViewsService>({
            openView: mockObject<IViewsService>()().openView.resolves(view)
        });
        const instantiationService = store.add(new TestInstantiationService());
        const chatService = upcastPartial<IChatService>({
            acquireExistingSession: () => references.acquire(resource.toString())
        });
        let sourceEditor: ChatEditorInput | undefined;
        let sourceGroup: IEditorGroup | undefined;
        if (options.editorClose) {
            sourceEditor = store.add(
                new ChatEditorInput(
                    resource,
                    {},
                    chatService,
                    upcastPartial<IDialogService>({}),
                    upcastPartial<IConfigurationService>({}),
                    upcastPartial<IChatSessionsService>({}),
                    instantiationService,
                    upcastPartial<IStorageService>({}),
                    new NullLogService(),
                    upcastPartial<IWorkspaceContextService>({}),
                    upcastPartial<IAgentHostEnablementService>({}),
                    new NullManagedSettingsService(),
                    {
                        _serviceBrand: undefined,
                        gateInfo: { state: AccountPolicyGateState.Inactive },
                        onDidChangeGateInfo: Event.None,
                        whenInitialized: async () => {}
                    },
                    upcastPartial<ILocalChatAvailabilityService>({ hidden: constObservable(false) })
                )
            );
            sourceEditor.updateModel(model);
            sourceRef.dispose();
            sourceGroup = upcastPartial<IEditorGroup>({
                id: 1,
                editors: [sourceEditor],
                closeEditor() {
                    return asPromise(() => {
                        if (options.editorClose === 'error') {
                            throw error;
                        }
                        if (options.editorClose === 'cancel') {
                            return false;
                        }
                        sourceEditor!.dispose();
                        return true;
                    });
                }
            });
        }
        const widgetService: IChatWidgetService = store.add(
            new ChatWidgetService(
                upcastPartial<IEditorGroupsService>({ groups: sourceGroup ? [sourceGroup] : [] }),
                viewsService,
                upcastPartial<IQuickChatService>({}),
                upcastPartial<ILayoutService>({}),
                upcastPartial<IEditorService>({
                    openEditor: async () => {
                        await open();
                        return undefined;
                    },
                    closeEditor: async () => {
                        await sourceGroup?.closeEditor();
                    }
                }),
                chatService,
                new NullLogService(),
                // The Chat view, as the host of its chats
                upcastPartial<IChatViewHostService>(
                    new ChatViewPaneHost(
                        viewsService,
                        upcastPartial<IViewDescriptorService>({}),
                        upcastPartial<IWorkbenchLayoutService>({}),
                        upcastPartial<IProgressService>({})
                    )
                )
            )
        );
        store.add(widgetService.register(widget));
        instantiationService.set(IChatWidgetService, widgetService);
        return {
            instantiationService,
            widgetService,
            widget,
            resource,
            sourceRef,
            sourceEditor,
            destinationRef,
            state,
            error,
            disposalCount: () => disposalCount
        };
    }

    for (const commandId of ['workbench.action.chat.openInEditor', 'workbench.action.chat.openInNewWindow']) {
        test(`${commandId} retains the model until the destination opens`, async () => {
            const services = createServices();
            const command = CommandsRegistry.getCommand(commandId);
            assert.ok(command);
            await services.instantiationService.invokeFunction(command.handler);
            assert.deepStrictEqual(services.state, { disposalCountWhenOpening: 0, cleared: true, opened: true });

            services.destinationRef.clear();
            assert.strictEqual(services.disposalCount(), 1);
        });
    }

    test('moving to the sidebar retains the model until the destination opens', async () => {
        const services = createServices();
        await services.widgetService.openSession(services.resource, ChatViewPaneTarget);
        assert.deepStrictEqual(services.state, { disposalCountWhenOpening: 0, cleared: true, opened: true });

        services.destinationRef.clear();
        assert.strictEqual(services.disposalCount(), 1);
    });

    for (const target of [ACTIVE_GROUP, AUX_WINDOW_GROUP, ChatViewPaneTarget] as const) {
        for (const failure of ['clear', 'open'] as const) {
            test(`releases the handoff reference when ${failure} fails for ${String(target)}`, async () => {
                const services = createServices({ failure });
                await assert.rejects(services.widgetService.openSession(services.resource, target), services.error);
                assert.strictEqual(services.disposalCount(), 1);
            });
        }
    }

    test('moving to the current sidebar does not clear the source', async () => {
        const services = createServices({ viewContext: { viewId: ChatViewId } });
        await services.widgetService.openSession(services.resource, ChatViewPaneTarget);
        assert.strictEqual(services.state.cleared, false);
        services.sourceRef.dispose();
        services.destinationRef.clear();
        assert.strictEqual(services.disposalCount(), 1);
    });

    for (const target of [ACTIVE_GROUP, AUX_WINDOW_GROUP, ChatViewPaneTarget] as const) {
        for (const editorClose of ['success', 'cancel', 'error'] as const) {
            test(`respects editor close ${editorClose} when moving to ${String(target)}`, async () => {
                const services = createServices({ editorClose });
                if (editorClose === 'error') {
                    await assert.rejects(services.widgetService.openSession(services.resource, target), services.error);
                } else {
                    await services.widgetService.openSession(services.resource, target);
                }

                assert.deepStrictEqual(
                    {
                        opened: services.state.opened,
                        sourceDisposed: services.sourceEditor?.isDisposed(),
                        disposals: services.disposalCount()
                    },
                    { opened: editorClose === 'success', sourceDisposed: editorClose === 'success', disposals: 0 }
                );

                services.sourceEditor?.dispose();
                services.destinationRef.clear();
                assert.strictEqual(services.disposalCount(), 1);
            });
        }
    }
});
