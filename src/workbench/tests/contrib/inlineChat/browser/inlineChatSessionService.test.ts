/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IAgentHostEnablementService } from '@vswork/agents/common/agentHostEnablementService.js';
import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IMarkdownString } from '@vswork/core/common/htmlContent.js';
import { Disposable, DisposableStore, IReference, toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { constObservable, observableValue, waitForState } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IActiveCodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import { Selection } from '@vswork/editor/common/core/selection.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IEditorWorkerService } from '@vswork/editor/common/services/editorWorker.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import {
    IResolvedTextEditorModel,
    ITextModelContentProvider,
    ITextModelService
} from '@vswork/editor/common/services/resolverService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import {
    IManagedSettingsService,
    NullManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { NullCommandService } from '@vswork/platform/tests/commands/common/nullCommandService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ChatAttachmentModel } from '../../../../src/contrib/chat/browser/attachments/chatAttachmentModel.js';
import { IChatWidget, IChatWidgetService } from '../../../../src/contrib/chat/browser/chat.js';
import { ChatEditingService } from '../../../../src/contrib/chat/browser/chatEditing/chatEditingServiceImpl.js';
import { ChatEditingSession } from '../../../../src/contrib/chat/browser/chatEditing/chatEditingSession.js';
import { ChatSessionsService } from '../../../../src/contrib/chat/browser/chatSessions/chatSessions.contribution.js';
import { IChatVariablesService } from '../../../../src/contrib/chat/common/attachments/chatVariables.js';
import { IChatDebugService } from '../../../../src/contrib/chat/common/chatDebugService.js';
import { ChatDebugServiceImpl } from '../../../../src/contrib/chat/common/chatDebugServiceImpl.js';
import {
    ChatOpenDiagnosticsService,
    IChatOpenDiagnosticsService
} from '../../../../src/contrib/chat/common/chatOpenDiagnosticsService.js';
import { IChatModelReference, IChatService } from '../../../../src/contrib/chat/common/chatService/chatService.js';
import { ChatService } from '../../../../src/contrib/chat/common/chatService/chatServiceImpl.js';
import {
    IChatSessionsService,
    ResolvedChatSessionsExtensionPoint,
    SessionType
} from '../../../../src/contrib/chat/common/chatSessionsService.js';
import { storeUserSelectedSessionType } from '../../../../src/contrib/chat/common/chatSessionTypePreference.js';
import {
    ChatAgentLocation,
    ChatConfiguration,
    ChatModeKind,
    SessionTypeSelectionReason
} from '../../../../src/contrib/chat/common/constants.js';
import {
    IChatEditingService,
    IChatEditReviewSession
} from '../../../../src/contrib/chat/common/editing/chatEditingService.js';
import {
    ILanguageModelChatMetadata,
    ILanguageModelsService
} from '../../../../src/contrib/chat/common/languageModels.js';
import { ILocalChatAvailabilityService } from '../../../../src/contrib/chat/common/localChatAvailability.js';
import {
    ChatModel,
    IChatModel,
    IChatModelInputState,
    IChatRequestModel,
    IInputModel
} from '../../../../src/contrib/chat/common/model/chatModel.js';
import {
    ChatTransferService,
    IChatTransferService
} from '../../../../src/contrib/chat/common/model/chatTransferService.js';
import { getChatSessionType, getNewChatSessionResource } from '../../../../src/contrib/chat/common/model/chatUri.js';
import { ModelSelectionReason } from '../../../../src/contrib/chat/common/modelSelection.js';
import {
    ChatAgentService,
    IChatAgentData,
    IChatAgentImplementation,
    IChatAgentService
} from '../../../../src/contrib/chat/common/participants/chatAgents.js';
import { IChatSlashCommandService } from '../../../../src/contrib/chat/common/participants/chatSlashCommands.js';
import { ICustomizationMigrationService } from '../../../../src/contrib/chat/common/promptSyntax/service/customizationMigrationService.js';
import { ICustomizationMigrationTelemetryService } from '../../../../src/contrib/chat/common/promptSyntax/service/customizationMigrationTelemetryService.js';
import { IPromptsService } from '../../../../src/contrib/chat/common/promptSyntax/service/promptsService.js';
import { InlineChatEditReviewSession } from '../../../../src/contrib/inlineChat/browser/inlineChatEditReviewSession.js';
import {
    IInlineChatSessionResolution,
    IInlineChatSessionResolver
} from '../../../../src/contrib/inlineChat/browser/inlineChatSessionResolver.js';
import {
    continueInPanelChat,
    IInlineChatSession,
    IInlineChatSessionService
} from '../../../../src/contrib/inlineChat/browser/inlineChatSessionService.js';
import { InlineChatSessionServiceImpl } from '../../../../src/contrib/inlineChat/browser/inlineChatSessionServiceImpl.js';
import { IMcpService } from '../../../../src/contrib/mcp/common/mcpTypes.js';
import {
    IMultiDiffSourceResolver,
    IMultiDiffSourceResolverService
} from '../../../../src/contrib/multiDiffEditor/browser/multiDiffSourceResolverService.js';
import { NotebookTextModel } from '../../../../src/contrib/notebook/common/model/notebookTextModel.js';
import { INotebookService } from '../../../../src/contrib/notebook/common/notebookService.js';
import { IWorkbenchAssignmentService } from '../../../../src/services/assignment/common/assignmentService.js';
import { nullExtensionDescription } from '../../../../src/services/extensions/common/extensions.js';
import { IFilesConfigurationService } from '../../../../src/services/filesConfiguration/common/filesConfigurationService.js';
import {
    AccountPolicyGateState,
    IAccountPolicyGateService
} from '../../../../src/services/policies/common/accountPolicyService.js';
import { IWorkspaceEditingService } from '../../../../src/services/workspaces/common/workspaceEditing.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import { TestContextService, TestStorageService } from '../../../common/workbenchTestServices.js';
import { NullWorkbenchAssignmentService } from '../../../services/assignment/common/nullAssignmentService.js';
import { NullLanguageModelsService } from '../../chat/common/languageModels.js';
import { MockChatVariablesService } from '../../chat/common/mockChatVariables.js';
import { MockPromptsService } from '../../chat/common/promptSyntax/service/mockPromptsService.js';
import { TestMcpService } from '../../mcp/common/testMcpService.js';
import { TestWorkerService } from './testWorkerService.js';

const agentHostContribution: ResolvedChatSessionsExtensionPoint = {
    type: SessionType.AgentHostCopilot,
    name: 'Agent Host Copilot',
    displayName: 'Agent Host Copilot',
    description: 'Test contribution',
    icon: undefined,
    locations: [ChatAgentLocation.EditorInline]
};

class TestInlineChatSessionResolver extends mock<IInlineChatSessionResolver>() {
    chatService!: IChatService;
    lockToAgent: ResolvedChatSessionsExtensionPoint | undefined;
    resolveCalls = 0;

    override resolve(
        _token: CancellationToken,
        _languageId: string | undefined,
        _targetUri: URI
    ): Promise<IInlineChatSessionResolution> {
        return asPromise(() => {
            this.resolveCalls++;
            return {
                modelRef: this.chatService.startNewLocalSession(ChatAgentLocation.EditorInline, { canUseTools: false }),
                lockToAgent: this.lockToAgent
            };
        });
    }
}

interface ReadonlyUpdate {
    readonly resource: URI;
    readonly value: true | IMarkdownString | false | 'toggle' | 'reset';
}

class TestFilesConfigurationService extends mock<IFilesConfigurationService>() {
    private readonly _updates = observableValue<readonly ReadonlyUpdate[]>(this, []);
    readonly updates = this._updates;

    override updateReadonly(
        resource: URI | URI[],
        value: true | IMarkdownString | false | 'toggle' | 'reset'
    ): Promise<void> {
        return asPromise(() => {
            for (const item of Array.isArray(resource) ? resource : [resource]) {
                this._updates.set([...this._updates.get(), { resource: item, value }], undefined);
            }
        });
    }

    async waitForUpdates(count: number): Promise<readonly ReadonlyUpdate[]> {
        return waitForState(this.updates.map((updates) => (updates.length >= count ? updates : undefined)));
    }
}

class TestTextModelService extends mock<ITextModelService>() {
    private readonly _models = new Map<string, ITextModel>();
    private readonly _providers = new Map<string, ITextModelContentProvider>();

    override registerTextModelContentProvider(scheme: string, provider: ITextModelContentProvider) {
        this._providers.set(scheme, provider);
        return toDisposable(() => this._providers.delete(scheme));
    }

    add(model: ITextModel): void {
        this._models.set(model.uri.toString(), model);
    }

    override async createModelReference(resource: URI): Promise<IReference<IResolvedTextEditorModel>> {
        let model = this._models.get(resource.toString());
        if (!model) {
            model = (await this._providers.get(resource.scheme)?.provideTextContent(resource)) ?? undefined;
            if (model) {
                this.add(model);
            }
        }
        assert.ok(model, `Expected a text model for ${resource.toString()}`);
        return { object: { textEditorModel: model } as IResolvedTextEditorModel, dispose: () => {} };
    }
}

function getAgentData(): IChatAgentData {
    return {
        name: 'inlineChatTestAgent',
        id: 'inlineChatTestAgent',
        extensionId: nullExtensionDescription.identifier,
        extensionVersion: undefined,
        extensionPublisherId: '',
        publisherDisplayName: '',
        extensionDisplayName: '',
        locations: [ChatAgentLocation.EditorInline],
        modes: [ChatModeKind.Ask],
        metadata: {},
        slashCommands: [],
        disambiguation: []
    };
}

suite('InlineChatSessionService', () => {
    const store = new DisposableStore();
    let service: InlineChatSessionServiceImpl;
    let chatService: IChatService;
    let modelService: IModelService;
    let resolver: TestInlineChatSessionResolver;
    let filesConfigurationService: TestFilesConfigurationService;
    let textModelService: TestTextModelService;

    setup(() => {
        const collection = new ServiceCollection();
        collection.set(ICommandService, NullCommandService);
        collection.set(IWorkbenchAssignmentService, new NullWorkbenchAssignmentService());
        collection.set(IChatAgentService, new SyncDescriptor(ChatAgentService));
        collection.set(IChatVariablesService, new MockChatVariablesService());
        collection.set(IChatSlashCommandService, new (class extends mock<IChatSlashCommandService>() {})());
        collection.set(IChatTransferService, new SyncDescriptor(ChatTransferService));
        collection.set(IChatSessionsService, new SyncDescriptor(ChatSessionsService));
        collection.set(IChatEditingService, new SyncDescriptor(ChatEditingService));
        collection.set(IEditorWorkerService, new SyncDescriptor(TestWorkerService));
        collection.set(IChatService, new SyncDescriptor(ChatService));
        collection.set(IChatOpenDiagnosticsService, new SyncDescriptor(ChatOpenDiagnosticsService));
        collection.set(IMcpService, new TestMcpService());
        collection.set(ICustomizationMigrationService, new (class extends mock<ICustomizationMigrationService>() {})());
        collection.set(
            ICustomizationMigrationTelemetryService,
            new (class extends mock<ICustomizationMigrationTelemetryService>() {})()
        );
        collection.set(IPromptsService, new MockPromptsService());
        collection.set(ILanguageModelsService, new SyncDescriptor(NullLanguageModelsService));
        collection.set(
            IChatDebugService,
            store.add(new ChatDebugServiceImpl(new TestConfigurationService(), store.add(new MockContextKeyService())))
        );
        collection.set(
            IMultiDiffSourceResolverService,
            new (class extends mock<IMultiDiffSourceResolverService>() {
                override registerResolver(_resolver: IMultiDiffSourceResolver) {
                    return Disposable.None;
                }
            })()
        );
        collection.set(
            IWorkspaceEditingService,
            new (class extends mock<IWorkspaceEditingService>() {
                override readonly onDidEnterWorkspace = Event.None;
            })()
        );
        collection.set(
            INotebookService,
            new (class extends mock<INotebookService>() {
                override getNotebookTextModel(_uri: URI): NotebookTextModel | undefined {
                    return undefined;
                }

                override hasSupportedNotebooks(_resource: URI): boolean {
                    return false;
                }
            })()
        );

        resolver = new TestInlineChatSessionResolver();
        filesConfigurationService = new TestFilesConfigurationService();
        textModelService = new TestTextModelService();
        collection.set(IInlineChatSessionResolver, resolver);
        collection.set(IFilesConfigurationService, filesConfigurationService);
        collection.set(ITextModelService, textModelService);

        const instantiationService = store.add(
            store.add(workbenchInstantiationService(undefined, store)).createChild(collection)
        );
        store.add(instantiationService.get(IEditorWorkerService) as TestWorkerService);
        store.add(instantiationService.get(IChatSessionsService) as ChatSessionsService);
        chatService = instantiationService.get(IChatService);
        store.add(chatService as ChatService);
        chatService.setSaveModelsEnabled(false);
        modelService = instantiationService.get(IModelService);
        resolver.chatService = chatService;

        const chatAgentService = instantiationService.get(IChatAgentService);
        const agent: IChatAgentImplementation = {
            invoke() {
                return Promise.resolve({});
            }
        };
        store.add(chatAgentService.registerAgent('inlineChatTestAgent', { ...getAgentData(), isDefault: true }));
        store.add(chatAgentService.registerAgentImplementation('inlineChatTestAgent', agent));

        service = store.add(instantiationService.createInstance(InlineChatSessionServiceImpl));
    });

    teardown(() => {
        store.clear();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    test('uses an edit review session and locks to the Agent Host contribution', async () => {
        resolver.lockToAgent = agentHostContribution;

        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.file, path: '/test/agent-host.ts' }))),
            false,
            CancellationToken.None
        );

        assert.deepStrictEqual(
            {
                usesEditReviewSession: session.editingSession instanceof InlineChatEditReviewSession,
                usesChatModelEditingSession: session.editingSession === session.chatModel.editingSession,
                locksToContribution: session.lockToAgent === agentHostContribution,
                chatModelEditingSession: session.chatModel.editingSession
            },
            {
                usesEditReviewSession: true,
                usesChatModelEditingSession: false,
                locksToContribution: true,
                chatModelEditingSession: undefined
            }
        );

        await disposeSession(session);
    });

    test('uses the legacy editing session without Agent Host locking', async () => {
        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.file, path: '/test/legacy.ts' }))),
            false,
            CancellationToken.None
        );

        assert.deepStrictEqual(
            {
                usesChatModelEditingSession: session.editingSession === session.chatModel.editingSession,
                lockToAgent: session.lockToAgent,
                readonlyUpdates: filesConfigurationService.updates.get()
            },
            { usesChatModelEditingSession: true, lockToAgent: undefined, readonlyUpdates: [] }
        );

        await disposeSession(session);
    });

    test('brackets a completed Agent Host turn with a read-only lock', async () => {
        resolver.lockToAgent = agentHostContribution;
        const uri = URI.from({ scheme: Schemas.file, path: '/test/complete.ts' });
        const session = await service.createSession(createEditor(createModel(uri)), false, CancellationToken.None);
        const request = (session.chatModel as ChatModel).addRequest({ text: '', parts: [] }, { variables: [] }, 0);
        assert.ok(request.response);

        await filesConfigurationService.waitForUpdates(1);
        request.response.complete();
        const updates = await filesConfigurationService.waitForUpdates(2);

        assert.deepStrictEqual(
            updates.map((update) => ({
                resource: update.resource.toString(),
                value: update.value === 'reset' ? 'reset' : typeof update.value === 'object' ? 'markdown' : update.value
            })),
            [
                { resource: uri.toString(), value: 'markdown' },
                { resource: uri.toString(), value: 'reset' }
            ]
        );

        session.dispose();
    });

    test('releases the read-only lock when an Agent Host turn is cancelled', async () => {
        resolver.lockToAgent = agentHostContribution;
        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.file, path: '/test/cancelled.ts' }))),
            false,
            CancellationToken.None
        );
        const request = (session.chatModel as ChatModel).addRequest({ text: '', parts: [] }, { variables: [] }, 0);
        assert.ok(request.response);

        await filesConfigurationService.waitForUpdates(1);
        request.response.cancel();
        const updates = await filesConfigurationService.waitForUpdates(2);

        assert.deepStrictEqual(
            updates.map((update) =>
                update.value === 'reset' ? 'reset' : typeof update.value === 'object' ? 'markdown' : update.value
            ),
            ['markdown', 'reset']
        );

        await waitForState(session.editingSession.entries.map((entries) => (entries.length > 0 ? entries : undefined)));
        await disposeSession(session);
    });

    test('releases the read-only lock when the inline chat session is disposed mid-turn', async () => {
        resolver.lockToAgent = agentHostContribution;
        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.file, path: '/test/disposed.ts' }))),
            false,
            CancellationToken.None
        );
        const request = (session.chatModel as ChatModel).addRequest({ text: '', parts: [] }, { variables: [] }, 0);
        assert.ok(request.response);

        await filesConfigurationService.waitForUpdates(1);
        session.dispose();
        const updates = await filesConfigurationService.waitForUpdates(2);

        assert.deepStrictEqual(
            updates.map((update) =>
                update.value === 'reset' ? 'reset' : typeof update.value === 'object' ? 'markdown' : update.value
            ),
            ['markdown', 'reset']
        );
    });

    test('uses the legacy path without resolving Agent Host for untitled documents', async () => {
        resolver.lockToAgent = agentHostContribution;

        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.untitled, path: '/test/untitled.ts' }))),
            false,
            CancellationToken.None
        );

        assert.deepStrictEqual(
            {
                resolveCalls: resolver.resolveCalls,
                usesChatModelEditingSession: session.editingSession === session.chatModel.editingSession,
                readonlyUpdates: filesConfigurationService.updates.get()
            },
            { resolveCalls: 0, usesChatModelEditingSession: true, readonlyUpdates: [] }
        );

        await disposeSession(session);
    });

    test('uses the legacy path without resolving Agent Host for notebooks', async () => {
        resolver.lockToAgent = agentHostContribution;

        const session = await service.createSession(
            createEditor(createModel(URI.from({ scheme: Schemas.file, path: '/test/notebook.ts' }))),
            true,
            CancellationToken.None
        );

        assert.deepStrictEqual(
            {
                resolveCalls: resolver.resolveCalls,
                usesChatModelEditingSession: session.editingSession === session.chatModel.editingSession,
                readonlyUpdates: filesConfigurationService.updates.get()
            },
            { resolveCalls: 0, usesChatModelEditingSession: true, readonlyUpdates: [] }
        );

        await disposeSession(session);
    });

    function createModel(uri: URI): ITextModel {
        const model = store.add(modelService.createModel('const value = 1;', null, uri, false));
        textModelService.add(model);
        return model;
    }

    function createEditor(model: ITextModel): IActiveCodeEditor {
        return new (class extends mock<IActiveCodeEditor>() {
            override getModel(): ITextModel {
                return model;
            }

            override getSelection(): Selection {
                return new Selection(1, 1, 1, 1);
            }
        })();
    }

    async function disposeSession(session: IInlineChatSession): Promise<void> {
        await session.editingSession.reject();
        if (session.editingSession instanceof ChatEditingSession) {
            await session.editingSession.stop();
        }
        session.dispose();
    }
});

suite('Inline Chat panel handoff', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createHandoff(
        options: {
            sourceType?: string;
            modelTarget?: string;
            settings?: Record<string, boolean>;
            localHidden?: boolean;
        } = {}
    ) {
        const services = store.add(new TestInstantiationService());
        const storage = store.add(new TestStorageService());
        const disposedEditing = store.add(new Emitter<void>());
        const sessionsChanged = store.add(new Emitter<IInlineChatSessionService>());
        const acquired: { type: string; reason: SessionTypeSelectionReason | undefined }[] = [];
        const localReasons: (SessionTypeSelectionReason | undefined)[] = [];
        const stateUpdates: Partial<IChatModelInputState>[] = [];
        const files: { uri: URI; range: IRange | undefined }[] = [];
        const sent: (string | undefined)[] = [];
        const opened: URI[] = [];
        let sourceDisposed = false;
        let targetDisposed = false;
        const uri = URI.file('/workspace/file.ts');
        const selection = new Selection(2, 1, 3, 5);
        const state: IChatModelInputState = {
            attachments: [
                { kind: 'file', id: 'context', name: 'context.ts', value: URI.file('/workspace/context.ts') }
            ],
            inputText: 'unsent draft',
            selections: [new Selection(1, 1, 1, 6)],
            selectedModel: {
                identifier: 'source-model',
                metadata: upcastPartial<ILanguageModelChatMetadata>({
                    id: 'source-model',
                    targetChatSessionType: options.modelTarget
                })
            },
            modelConfiguration: { reasoningEffort: 'low' },
            modelConfigurationIsTransient: true,
            selectedModelReason: ModelSelectionReason.UserSelection,
            mode: { id: 'ask', kind: ChatModeKind.Ask },
            contrib: { inlineChat: { context: 'preserved' } }
        };
        const sourceModel: IChatModel = new (class extends mock<IChatModel>() {
            override readonly sessionResource = getNewChatSessionResource(options.sourceType ?? SessionType.Local);
            override readonly inputModel = new (class extends mock<IInputModel>() {
                override readonly state = constObservable(state);
            })();
            override getRequests(): IChatRequestModel[] {
                return [request];
            }
        })();
        const request: IChatRequestModel = new (class extends mock<IChatRequestModel>() {
            override readonly session = sourceModel;
            override readonly message = { text: 'fix the selection', parts: [] };
        })();
        const target = new (class extends mock<IChatModel>() {
            override readonly sessionResource = getNewChatSessionResource(SessionType.AgentHostCopilot);
            override readonly inputModel = new (class extends mock<IInputModel>() {
                override setState(value: Partial<IChatModelInputState>) {
                    stateUpdates.push(value);
                }
            })();
        })();
        const reference = Object.assign(store.add(toDisposable(() => (targetDisposed = true))), { object: target });
        let acquire: () => Promise<IChatModelReference | undefined> = () => Promise.resolve(reference);
        services.stub(IChatService, {
            startNewLocalSession: (_location, startOptions) => {
                localReasons.push(startOptions?.sessionTypeSelectionReason);
                return reference;
            },
            acquireOrLoadSession: async (resource, _location, _token, _owner, reason) => {
                acquired.push({ type: getChatSessionType(resource), reason });
                return acquire();
            }
        });
        const widget = new (class extends mock<IChatWidget>() {
            override readonly attachmentModel = new (class extends mock<ChatAttachmentModel>() {
                override addFile(resource: URI, range?: IRange) {
                    return asPromise(() => {
                        files.push({ uri: resource, range });
                    });
                }
            })();
            override acceptInput(query?: string) {
                return asPromise(() => {
                    sent.push(query);
                    return undefined;
                });
            }
        })();
        services.stub(IChatWidgetService, {
            openSession: (resource) =>
                asPromise(() => {
                    opened.push(resource);
                    return widget;
                })
        });
        services.stub(
            IConfigurationService,
            new TestConfigurationService({
                [ChatConfiguration.DefaultToCopilotHarness]: true,
                [ChatConfiguration.EditorPreferCopilotHarness]: true,
                ...options.settings
            })
        );
        services.stub(IChatSessionsService, {
            getChatSessionContribution: () => undefined,
            getAllChatSessionContributions: () => []
        });
        services.stub(IStorageService, storage);
        services.stub(IWorkspaceContextService, new TestContextService());
        services.stub(IAgentHostEnablementService, {
            enabled: constObservable(true),
            managedSandboxEnforced: constObservable(false)
        });
        services.stub(
            ILocalChatAvailabilityService,
            upcastPartial<ILocalChatAvailabilityService>({ hidden: constObservable(options.localHidden ?? false) })
        );
        services.stub(IManagedSettingsService, new NullManagedSettingsService());
        services.stub(IAccountPolicyGateService, {
            gateInfo: { state: AccountPolicyGateState.Inactive },
            onDidChangeGateInfo: Event.None,
            whenInitialized: async () => {}
        });
        const session: IInlineChatSession = new (class extends mock<IInlineChatSession>() {
            override readonly chatModel = sourceModel;
            override readonly uri = uri;
            override readonly initialSelection = selection;
            override readonly editingSession = new (class extends mock<IChatEditReviewSession>() {
                override readonly onDidDispose = disposedEditing.event;
            })();
            override dispose() {
                sourceDisposed = true;
                sessionsChanged.fire(inlineSessionService);
                disposedEditing.fire();
            }
        })();
        const inlineSessionService: IInlineChatSessionService = services.stub(IInlineChatSessionService, {
            onDidChangeSessions: sessionsChanged.event,
            getSessionBySessionUri: () => (sourceDisposed ? undefined : session)
        });
        return {
            services,
            storage,
            session,
            state,
            uri,
            selection,
            acquired,
            localReasons,
            stateUpdates,
            files,
            sent,
            opened,
            reference,
            setAcquisition: (value: typeof acquire) => (acquire = value),
            cancel: () => session.dispose(),
            disposed: () => ({ source: sourceDisposed, target: targetDisposed })
        };
    }

    test('uses Copilot and preserves the prompt, draft context and selected code', async () => {
        const fixture = createHandoff();
        await continueInPanelChat(fixture.services, fixture.session);
        assert.deepStrictEqual(
            {
                acquired: fixture.acquired,
                local: fixture.localReasons,
                state: fixture.stateUpdates,
                files: fixture.files,
                sent: fixture.sent,
                disposed: fixture.disposed()
            },
            {
                acquired: [{ type: SessionType.AgentHostCopilot, reason: 'copilotPreference' }],
                local: [],
                state: [
                    {
                        inputText: fixture.state.inputText,
                        selections: fixture.state.selections,
                        attachments: fixture.state.attachments,
                        contrib: fixture.state.contrib,
                        mode: { id: 'agent', kind: ChatModeKind.Agent }
                    }
                ],
                files: [{ uri: fixture.uri, range: fixture.selection }],
                sent: ['fix the selection'],
                disposed: { source: true, target: true }
            }
        );
    });

    test('preserves model configuration only for the same harness or a model targeting the destination', async () => {
        const results = [];
        const expected = [];
        for (const options of [
            { sourceType: SessionType.AgentHostCopilot },
            { modelTarget: SessionType.AgentHostCopilot }
        ]) {
            const fixture = createHandoff(options);
            await continueInPanelChat(fixture.services, fixture.session);
            results.push(fixture.stateUpdates);
            expected.push([{ ...fixture.state, mode: { id: 'agent', kind: ChatModeKind.Agent } }]);
        }
        assert.deepStrictEqual(results, expected);
    });

    test('preserves remembered Claude and Codex choices and their selection reason', async () => {
        const results = [];
        for (const type of [SessionType.AgentHostClaude, SessionType.AgentHostCodex]) {
            const fixture = createHandoff();
            storeUserSelectedSessionType(fixture.storage, type);
            await continueInPanelChat(fixture.services, fixture.session);
            results.push(fixture.acquired);
        }
        assert.deepStrictEqual(
            results,
            [SessionType.AgentHostClaude, SessionType.AgentHostCodex].map((type) => [
                { type, reason: 'rememberedSelection' }
            ])
        );
    });

    test('failed acquisition preserves inline chat and never falls back to Local', async () => {
        const fixture = createHandoff();
        fixture.setAcquisition(() => Promise.resolve(undefined));
        await assert.rejects(
            continueInPanelChat(fixture.services, fixture.session),
            /Could not start the selected chat session/
        );
        assert.deepStrictEqual(
            { local: fixture.localReasons, opened: fixture.opened, sent: fixture.sent, disposed: fixture.disposed() },
            { local: [], opened: [], sent: [], disposed: { source: false, target: false } }
        );
    });

    test('while Local chats are hidden, no other agent available reports failure instead of falling back to Local; otherwise Local is the fallback', async () => {
        const settings = {
            [ChatConfiguration.DefaultToCopilotHarness]: false,
            [ChatConfiguration.EditorPreferCopilotHarness]: false,
            [ChatConfiguration.EditorLocalAgentEnabled]: false
        };
        const hidden = createHandoff({ settings, localHidden: true });
        hidden.setAcquisition(() => Promise.resolve(undefined));
        await assert.rejects(
            continueInPanelChat(hidden.services, hidden.session),
            /Could not start the selected chat session/
        );
        const shown = createHandoff({ settings });
        await continueInPanelChat(shown.services, shown.session);

        assert.deepStrictEqual(
            {
                hidden: {
                    acquired: hidden.acquired.map(({ type }) => type),
                    local: hidden.localReasons.length,
                    opened: hidden.opened.length
                },
                shown: { acquired: shown.acquired.map(({ type }) => type), local: shown.localReasons.length }
            },
            {
                hidden: { acquired: [SessionType.AgentHostCopilot], local: 0, opened: 0 },
                shown: { acquired: [], local: 1 }
            }
        );
    });

    test('disposing inline chat during acquisition releases the target without sending', async () => {
        const fixture = createHandoff();
        const acquisition = new DeferredPromise<IChatModelReference>();
        const started = new DeferredPromise<void>();
        fixture.setAcquisition(() => {
            void started.complete();
            return acquisition.p;
        });
        const handoff = continueInPanelChat(fixture.services, fixture.session);
        await started.p;
        fixture.cancel();
        await acquisition.complete(fixture.reference);
        await assert.rejects(handoff, isCancellationError);
        assert.deepStrictEqual(
            { opened: fixture.opened, sent: fixture.sent, disposed: fixture.disposed() },
            { opened: [], sent: [], disposed: { source: true, target: true } }
        );
    });
});
