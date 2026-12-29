/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAgentHostEnablementService } from '@vswork/agents/common/agentHostEnablementService.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import {
    CodeEditorWidget,
    ICodeEditorWidgetOptions
} from '@vswork/editor/browser/widget/codeEditor/codeEditorWidget.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { IAccessibleViewService } from '@vswork/platform/accessibility/browser/accessibleView.js';
import { IMenuService, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import {
    IMarkdownRendererService,
    MarkdownRendererService
} from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { IUpdateService, StateType } from '@vswork/platform/update/common/update.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { ISharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';
import { IWorkspace, IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IViewDescriptorService } from '../../../../src/common/views.js';
import { IVoiceModeOnboardingService } from '../../../../src/contrib/agentsVoice/browser/voiceModeOnboarding.js';
import { IAgentHostCustomizationService } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { IAgentHostNewSessionFolderService } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostNewSessionFolderService.js';
import { IAgentHostSessionWorkingDirectoryResolver } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostSessionWorkingDirectoryResolver.js';
import { IAgentSessionsService } from '../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import { IChatAttachmentResolveService } from '../../../../src/contrib/chat/browser/attachments/chatAttachmentResolveService.js';
import { IChatAttachmentWidgetRegistry } from '../../../../src/contrib/chat/browser/attachments/chatAttachmentWidgetRegistry.js';
import { IChatContextPickService } from '../../../../src/contrib/chat/browser/attachments/chatContextPickService.js';
import { IChatUserImageAttachmentService } from '../../../../src/contrib/chat/browser/attachments/chatUserImageAttachments.js';
import { IChatAccessibilityService, IChatWidgetService } from '../../../../src/contrib/chat/browser/chat.js';
import { IChatImageCarouselService } from '../../../../src/contrib/chat/browser/chatImageCarouselService.js';
import { IChatTipService } from '../../../../src/contrib/chat/browser/chatTipService.js';
import { IChatContextService } from '../../../../src/contrib/chat/browser/contextContrib/chatContextService.js';
import { ChatSuggestedRequestService } from '../../../../src/contrib/chat/browser/sessionObserver/chatSuggestedRequestService.js';
import {
    ChatSpeechToTextState,
    IChatSpeechToTextService
} from '../../../../src/contrib/chat/browser/speechToText/chatSpeechToTextService.js';
import { IDictationOnboardingService } from '../../../../src/contrib/chat/browser/speechToText/dictationOnboarding.js';
import { IChatInputNoticeHubService } from '../../../../src/contrib/chat/browser/widget/input/chatInputNoticeHub.js';
import { IChatInputNotificationService } from '../../../../src/contrib/chat/browser/widget/input/chatInputNotificationService.js';
import { IChatDebugService } from '../../../../src/contrib/chat/common/chatDebugService.js';
import { ChatMode, IChatModeService } from '../../../../src/contrib/chat/common/chatModes.js';
import {
    ChatOpenDiagnosticsService,
    IChatOpenDiagnosticsService
} from '../../../../src/contrib/chat/common/chatOpenDiagnosticsService.js';
import { IChatService } from '../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatSessionsService } from '../../../../src/contrib/chat/common/chatSessionsService.js';
import { ChatAgentLocation } from '../../../../src/contrib/chat/common/constants.js';
import { ICustomizationHarnessService } from '../../../../src/contrib/chat/common/customizationHarnessService.js';
import { IChatEditingService } from '../../../../src/contrib/chat/common/editing/chatEditingService.js';
import { ILanguageModelsService } from '../../../../src/contrib/chat/common/languageModels.js';
import { ChatModel } from '../../../../src/contrib/chat/common/model/chatModel.js';
import { IChatAgentService } from '../../../../src/contrib/chat/common/participants/chatAgents.js';
import { IChatSlashCommandService } from '../../../../src/contrib/chat/common/participants/chatSlashCommands.js';
import { Target } from '../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../../../src/contrib/chat/common/promptSyntax/service/promptsService.js';
import { IChatSuggestedRequestService } from '../../../../src/contrib/chat/common/sessionObserver/chatSessionObserver.js';
import {
    IArtifactSourceGroup,
    IChatArtifacts,
    IChatArtifactsService
} from '../../../../src/contrib/chat/common/tools/chatArtifactsService.js';
import { IChatTodoListService } from '../../../../src/contrib/chat/common/tools/chatTodoListService.js';
import { ILanguageModelToolsService } from '../../../../src/contrib/chat/common/tools/languageModelToolsService.js';
import { IChatLayoutService } from '../../../../src/contrib/chat/common/widget/chatLayoutService.js';
import { IChatWidgetHistoryService } from '../../../../src/contrib/chat/common/widget/chatWidgetHistoryService.js';
import { InlineChatZoneWidget } from '../../../../src/contrib/inlineChat/browser/inlineChatZoneWidget.js';
import { ISCMService } from '../../../../src/contrib/scm/common/scm.js';
import { IWorkbenchAssignmentService } from '../../../../src/services/assignment/common/assignmentService.js';
import {
    ChatEntitlement,
    IChatEntitlementService
} from '../../../../src/services/chat/common/chatEntitlementService.js';
import { IDecorationsService } from '../../../../src/services/decorations/common/decorations.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import { IExtensionService } from '../../../../src/services/extensions/common/extensions.js';
import { IWorkbenchLayoutService } from '../../../../src/services/layout/browser/layoutService.js';
import { ILifecycleService } from '../../../../src/services/lifecycle/common/lifecycle.js';
import { INotebookDocumentService } from '../../../../src/services/notebook/common/notebookDocumentService.js';
import { IPathService } from '../../../../src/services/path/common/pathService.js';
import { IRemoteAgentService } from '../../../../src/services/remote/common/remoteAgentService.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import { TestPathService, TestRemoteAgentService } from '../../workbenchTestServices.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    createTextModel,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices
} from '../fixtureUtils.js';

// Side-effect import: registers InputEditorDecorations into ChatWidget.CONTRIBS
// so the placeholder decoration is rendered.
import '../../../../src/contrib/chat/browser/widget/input/editor/chatInputEditorContrib.js';

// CSS imports
import '../../../../src/contrib/inlineChat/browser/media/inlineChat.css';
import '../../../../src/contrib/chat/browser/widget/media/chat.css';
import '@vswork/editor/contrib/zoneWidget/browser/zoneWidget.css';
import '@vswork/core/browser/ui/codicons/codiconStyles.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';

import {
    ILocalChatAvailabilityService,
    LocalChatAvailabilityService
} from '../../../../src/contrib/chat/common/localChatAvailability.js';
import { MockChatModeService } from '../../../contrib/chat/common/mockChatModeService.js';

const SAMPLE_CODE = `import { useState, useEffect } from 'react';

interface User {
	id: number;
	name: string;
	email: string;
}

function useUsers() {
	const [users, setUsers] = useState<User[]>([]);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		fetch('/api/users')
			.then(res => res.json())
			.then(data => {
				setUsers(data);
				setLoading(false);
			});
	}, []);

	return { users, loading };
}

export function UserList() {
	const { users, loading } = useUsers();

	if (loading) {
		return <div>Loading...</div>;
	}

	return (
		<ul>
			{users.map(user => (
				<li key={user.id}>{user.name}</li>
			))}
		</ul>
	);
}
`;

// Register fake menu items once at module scope (not per-render) to avoid
// duplicates when Dark and Light fixtures are rendered simultaneously,
// since MenuRegistry is a global singleton.
MenuRegistry.appendMenuItem(MenuId.ChatEditorInlineExecute, {
    group: 'navigation',
    order: 1,
    command: { id: 'inlineChat.accept', title: 'Accept' }
});
MenuRegistry.appendMenuItem(MenuId.ChatEditorInlineExecute, {
    group: 'navigation',
    order: 2,
    command: { id: 'inlineChat.discard', title: 'Discard' }
});
MenuRegistry.appendMenuItem(MenuId.ChatInput, {
    group: 'navigation',
    order: -1,
    command: { id: 'workbench.action.chat.attachContext', title: '+', icon: Codicon.add }
});
MenuRegistry.appendMenuItem(MenuId.ChatInput, {
    group: 'navigation',
    order: 3,
    command: { id: 'workbench.action.chat.openModelPicker', title: 'GPT-4.1' }
});
MenuRegistry.appendMenuItem(MenuId.ChatExecute, {
    group: 'navigation',
    order: 4,
    command: { id: 'workbench.action.chat.submit', title: 'Send', icon: Codicon.newLine }
});

function renderInlineChatZoneWidget(
    { container, disposableStore, theme, focus }: ComponentFixtureContext,
    showTerminationCard: boolean
): void {
    container.style.width = '600px';
    container.style.height = '700px';
    container.style.border = '1px solid var(--vscode-editorWidget-border)';

    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.define(IContextKeyService, ContextKeyService);
            reg.define(IMenuService, MenuService);
            reg.define(IMarkdownRendererService, MarkdownRendererService);
            reg.define(IChatSuggestedRequestService, ChatSuggestedRequestService);
            reg.defineInstance(IRemoteAgentService, new TestRemoteAgentService());

            reg.defineInstance(
                IAccessibleViewService,
                new (class extends mock<IAccessibleViewService>() {
                    declare readonly _serviceBrand: undefined;
                    override getOpenAriaHint() {
                        return '';
                    }
                })()
            );
            reg.defineInstance(
                IProductService,
                new (class extends mock<IProductService>() {
                    override readonly urlProtocol = 'vscode';
                })()
            );
            reg.defineInstance(
                ILifecycleService,
                new (class extends mock<ILifecycleService>() {
                    declare readonly _serviceBrand: undefined;
                    override readonly onBeforeShutdown = Event.None;
                    override readonly onWillShutdown = Event.None;
                    override readonly onDidShutdown = Event.None;
                    override readonly onShutdownVeto = Event.None;
                })()
            );

            // Chat services
            reg.defineInstance(
                IChatService,
                new (class extends mock<IChatService>() {
                    override readonly onDidPerformUserAction = Event.None;
                    override readonly onDidSubmitRequest = Event.None;
                    override readonly requestInProgressObs = observableValue('requestInProgress', false);
                    override hasSessions() {
                        return false;
                    }
                })()
            );
            reg.defineInstance(
                IChatAgentService,
                new (class extends mock<IChatAgentService>() {
                    override readonly onDidChangeAgents = Event.None;
                    override getAgents() {
                        return [];
                    }
                    override getActivatedAgents() {
                        return [];
                    }
                })()
            );
            reg.defineInstance(
                IChatWidgetService,
                new (class extends mock<IChatWidgetService>() {
                    getWidgetBySessionId() {
                        return undefined;
                    }
                    override register() {
                        return { dispose() {} };
                    }
                })()
            );
            reg.defineInstance(
                IChatAccessibilityService,
                new (class extends mock<IChatAccessibilityService>() {
                    override acceptRequest() {}
                    override acceptResponse() {}
                })()
            );
            reg.defineInstance(
                IChatSpeechToTextService,
                new (class extends mock<IChatSpeechToTextService>() {
                    override readonly onDidChangeState = Event.None;
                    override readonly onDidChangePreparingModel = Event.None;
                    override readonly state = ChatSpeechToTextState.Idle;
                    override readonly isPreparingModel = false;
                })()
            );
            reg.defineInstance(
                IChatSlashCommandService,
                new (class extends mock<IChatSlashCommandService>() {
                    override readonly onDidChangeCommands = Event.None;
                    override getCommands() {
                        return [];
                    }
                })()
            );
            reg.defineInstance(IPromptsService, new (class extends mock<IPromptsService>() {})());
            reg.defineInstance(
                IChatLayoutService,
                new (class extends mock<IChatLayoutService>() {
                    override readonly fontFamily = observableValue<string | null>('fontFamily', null);
                    override readonly fontSize = observableValue('fontSize', 13);
                })()
            );
            reg.defineInstance(
                IChatTipService,
                new (class extends mock<IChatTipService>() {
                    override readonly onDidChangeTip = Event.None;
                    override resetSession() {}
                })()
            );
            reg.define(IChatOpenDiagnosticsService, ChatOpenDiagnosticsService);
            reg.defineInstance(
                IChatDebugService,
                new (class extends mock<IChatDebugService>() {
                    override readonly onDidAddEvent = Event.None;
                    override getEvents() {
                        return [];
                    }
                })()
            );
            reg.defineInstance(
                IChatEntitlementService,
                new (class extends mock<IChatEntitlementService>() {
                    override readonly sentimentObs = observableValue('sentiment', { completed: true });
                    override readonly anonymousObs = observableValue('anonymous', false);
                    override readonly onDidChangeAnonymous = Event.None;
                    override readonly onDidChangeEntitlement = Event.None;
                    override readonly onDidChangeSentiment = Event.None;
                    // A signed-in, set-up user so the model picker renders normally
                    // (no Restricted / Sign In state) in this fixture.
                    override readonly sentiment = { completed: true };
                    override readonly entitlement = ChatEntitlement.Pro;
                    override readonly anonymous = false;
                    override readonly hasByokModels = false;
                    override readonly quotas = {};
                    override readonly onDidChangeQuotaRemaining = Event.None;
                    override readonly onDidChangeUsageBasedBilling = Event.None;
                })()
            );
            reg.defineInstance(IChatModeService, new MockChatModeService());
            reg.defineInstance(
                IChatSessionsService,
                new (class extends mock<IChatSessionsService>() {
                    override getAllChatSessionContributions() {
                        return [];
                    }
                    override readonly onDidChangeSessionOptions = Event.None;
                    override readonly onDidChangeOptionGroups = Event.None;
                    override readonly onDidChangeAvailability = Event.None;
                    override readonly onDidChangeCustomizations = Event.None;
                    override readonly onDidChangeContentProviderSchemes = Event.None;
                    override readonly onDidChangeItemsProviders = Event.None;
                    override readonly onDidChangeSessionItems = Event.None;
                    override readonly onDidCommitSession = Event.None;
                    override readonly onDidChangeInProgress = Event.None;
                    override sessionSupportsFork() {
                        return false;
                    }
                    override sessionSupportsSideChat() {
                        return false;
                    }
                    override supportsDelegationForSessionType() {
                        return false;
                    }
                    override getOptionGroupsForSessionType() {
                        return undefined;
                    }
                    override getCustomAgentTargetForSessionType() {
                        return Target.Undefined;
                    }
                    override requiresCustomModelsForSessionType() {
                        return false;
                    }
                    override supportsAutoModelForSessionType() {
                        return true;
                    }
                    override getChatSessionContribution() {
                        return undefined;
                    }
                    override getCapabilitiesForSessionType() {
                        return undefined;
                    }
                    override getSessionOptions() {
                        return undefined;
                    }
                    override hasCustomizationsProvider() {
                        return false;
                    }
                })()
            );
            reg.defineInstance(
                ILanguageModelsService,
                new (class extends mock<ILanguageModelsService>() {
                    override readonly onDidChangeLanguageModels = Event.None;
                    override readonly onDidChangeModelVisibility = Event.None;
                    override getLanguageModelIds() {
                        return [];
                    }
                    override getVendors() {
                        return [];
                    }
                })()
            );
            reg.defineInstance(
                ILanguageModelToolsService,
                new (class extends mock<ILanguageModelToolsService>() {
                    override readonly onDidChangeTools = Event.None;
                    override getTools() {
                        return [];
                    }
                    override observeTools() {
                        return observableValue('tools', []);
                    }
                    override getToolSetsForModel() {
                        return [];
                    }
                })()
            );
            reg.defineInstance(
                IAgentSessionsService,
                new (class extends mock<IAgentSessionsService>() {
                    override getSession() {
                        return undefined;
                    }
                    override readonly model = new (class extends mock<IAgentSessionsService['model']>() {
                        override readonly onDidChangeSessions = Event.None;
                    })();
                })()
            );
            reg.defineInstance(
                IAgentHostSessionWorkingDirectoryResolver,
                new (class extends mock<IAgentHostSessionWorkingDirectoryResolver>() {
                    override resolve() {
                        return undefined;
                    }
                })()
            );
            reg.defineInstance(
                IAgentHostNewSessionFolderService,
                new (class extends mock<IAgentHostNewSessionFolderService>() {
                    override readonly onDidChangeFolder = Event.None;
                    override getFolder() {
                        return undefined;
                    }
                })()
            );
            reg.defineInstance(
                IAgentHostCustomizationService,
                new (class extends mock<IAgentHostCustomizationService>() {
                    override readonly onDidChangeCustomizations = Event.None;
                    override getFolderPickerDecision() {
                        return undefined;
                    }
                })()
            );
            reg.defineInstance(
                IAgentHostEnablementService,
                new (class extends mock<IAgentHostEnablementService>() {
                    override readonly enabled = constObservable(false);
                    override readonly managedSandboxEnforced = constObservable(false);
                    override readonly managedSandboxAllowsBypass = constObservable(true);
                })()
            );
            reg.define(ILocalChatAvailabilityService, LocalChatAvailabilityService);
            reg.defineInstance(IChatContextService, new (class extends mock<IChatContextService>() {})());
            reg.defineInstance(
                IChatAttachmentWidgetRegistry,
                new (class extends mock<IChatAttachmentWidgetRegistry>() {})()
            );
            reg.defineInstance(
                IChatAttachmentResolveService,
                new (class extends mock<IChatAttachmentResolveService>() {})()
            );
            reg.defineInstance(IChatImageCarouselService, new (class extends mock<IChatImageCarouselService>() {})());
            reg.defineInstance(
                IChatArtifactsService,
                new (class extends mock<IChatArtifactsService>() {
                    override getArtifacts(): IChatArtifacts {
                        return new (class extends mock<IChatArtifacts>() {
                            override readonly artifactGroups = observableValue<readonly IArtifactSourceGroup[]>(
                                'artifactGroups',
                                []
                            );
                            override setAgentArtifacts() {}
                            override clearAgentArtifacts() {}
                            override clearSubagentArtifacts() {}
                            override migrate() {}
                        })();
                    }
                })()
            );
            reg.defineInstance(
                IChatTodoListService,
                new (class extends mock<IChatTodoListService>() {
                    override readonly onDidUpdateTodos = Event.None;
                    override getTodos() {
                        return [];
                    }
                    override setTodos() {}
                    override migrateTodos() {}
                })()
            );
            reg.defineInstance(
                IChatWidgetHistoryService,
                new (class extends mock<IChatWidgetHistoryService>() {
                    override getHistory() {
                        return [];
                    }
                    override readonly onDidChangeHistory = Event.None;
                })()
            );
            reg.defineInstance(
                IChatEditingService,
                new (class extends mock<IChatEditingService>() {
                    override editingSessionsObs = observableValue('editingSessionsObs', []);
                    override getEditingSession() {
                        return undefined;
                    }
                })()
            );
            reg.defineInstance(
                IChatInputNotificationService,
                new (class extends mock<IChatInputNotificationService>() {
                    override readonly onDidChange = Event.None;
                    override getActiveNotification() {
                        return undefined;
                    }
                    override announceRendered() {}
                })()
            );
            reg.defineInstance(
                IDictationOnboardingService,
                new (class extends mock<IDictationOnboardingService>() {
                    override readonly isVisible = false;
                    override registerHost() {
                        return Disposable.None;
                    }
                })()
            );
            reg.defineInstance(
                IVoiceModeOnboardingService,
                new (class extends mock<IVoiceModeOnboardingService>() {
                    override readonly isVisible = false;
                    override registerHost() {
                        return Disposable.None;
                    }
                })()
            );
            reg.defineInstance(
                IChatInputNoticeHubService,
                new (class extends mock<IChatInputNoticeHubService>() {
                    override registerHost() {
                        return Disposable.None;
                    }
                    override toggleNoticeFocus() {
                        return false;
                    }
                })()
            );
            reg.defineInstance(
                IChatUserImageAttachmentService,
                new (class extends mock<IChatUserImageAttachmentService>() {
                    override readonly onDidAttachImages = Event.None;
                    override didAttachImages() {}
                })()
            );
            reg.defineInstance(
                ICustomizationHarnessService,
                new (class extends mock<ICustomizationHarnessService>() {
                    override readonly onDidChangeSlashCommands = Event.None;
                    override readonly onDidChangeCustomAgents = Event.None;
                })()
            );
            reg.defineInstance(IChatContextPickService, new (class extends mock<IChatContextPickService>() {})());
            reg.defineInstance(
                IDecorationsService,
                new (class extends mock<IDecorationsService>() {
                    override readonly onDidChangeDecorations = Event.None;
                })()
            );
            reg.defineInstance(
                ITextFileService,
                new (class extends mock<ITextFileService>() {
                    override readonly untitled = new (class extends mock<ITextFileService['untitled']>() {
                        override readonly onDidChangeLabel = Event.None;
                    })();
                })()
            );
            reg.defineInstance(
                IFileService,
                new (class extends mock<IFileService>() {
                    override readonly onDidFilesChange = Event.None;
                    override readonly onDidRunOperation = Event.None;
                })()
            );
            reg.defineInstance(
                IEditorService,
                new (class extends mock<IEditorService>() {
                    override readonly onDidActiveEditorChange = Event.None;
                })()
            );
            reg.defineInstance(
                ISharedWebContentExtractorService,
                new (class extends mock<ISharedWebContentExtractorService>() {})()
            );
            reg.defineInstance(
                IWorkbenchAssignmentService,
                new (class extends mock<IWorkbenchAssignmentService>() {
                    override getCurrentExperiments() {
                        return Promise.resolve([]);
                    }
                    override getTreatment() {
                        return Promise.resolve(undefined);
                    }
                    override readonly onDidRefetchAssignments = Event.None;
                })()
            );
            reg.defineInstance(
                IWorkbenchLayoutService,
                new (class extends mock<IWorkbenchLayoutService>() {
                    declare readonly _serviceBrand: undefined;
                    override get mainContainer() {
                        return container;
                    }
                    override get activeContainer() {
                        return container;
                    }
                    override get mainContainerDimension() {
                        return { width: 600, height: 400 };
                    }
                    override get activeContainerDimension() {
                        return { width: 600, height: 400 };
                    }
                    override readonly mainContainerOffset = { top: 0, quickPickTop: 0 };
                    override readonly onDidLayoutMainContainer = Event.None;
                    override readonly onDidLayoutActiveContainer = Event.None;
                    override readonly onDidLayoutContainer = Event.None;
                    override readonly onDidChangeActiveContainer = Event.None;
                    override readonly onDidAddContainer = Event.None;
                    override get containers() {
                        return [container];
                    }
                    override getContainer() {
                        return container;
                    }
                    override whenContainerStylesLoaded() {
                        return undefined;
                    }
                    override readonly onDidChangePartVisibility = Event.None;
                    override readonly onDidChangeWindowMaximized = Event.None;
                    override isVisible() {
                        return true;
                    }
                })()
            );
            reg.defineInstance(
                IViewDescriptorService,
                new (class extends mock<IViewDescriptorService>() {
                    override readonly onDidChangeLocation = Event.None;
                })()
            );
            reg.defineInstance(
                IWorkspaceContextService,
                new (class extends mock<IWorkspaceContextService>() {
                    override readonly onDidChangeWorkspaceFolders = Event.None;
                    override getWorkspace(): IWorkspace {
                        return testIWorkspace({ id: '', folders: [], configuration: undefined });
                    }
                })()
            );
            reg.defineInstance(
                IExtensionService,
                new (class extends mock<IExtensionService>() {
                    override readonly onDidChangeExtensions = Event.None;
                })()
            );
            reg.defineInstance(IPathService, new TestPathService());
            reg.defineInstance(IListService, new ListService());
            reg.defineInstance(INotebookDocumentService, new (class extends mock<INotebookDocumentService>() {})());
            reg.defineInstance(
                ISCMService,
                new (class extends mock<ISCMService>() {
                    override readonly onDidAddRepository = Event.None;
                    override readonly onDidRemoveRepository = Event.None;
                    override readonly repositories = [];
                    override readonly repositoryCount = 0;
                })()
            );
            reg.defineInstance(
                IActionWidgetService,
                new (class extends mock<IActionWidgetService>() {
                    override show() {}
                    override hide() {}
                    override get isVisible() {
                        return false;
                    }
                })()
            );
            reg.defineInstance(IFileDialogService, new (class extends mock<IFileDialogService>() {})());
            reg.defineInstance(
                IUpdateService,
                new (class extends mock<IUpdateService>() {
                    override readonly onStateChange = Event.None;
                    override get state() {
                        return { type: StateType.Uninitialized as const };
                    }
                })()
            );
            reg.defineInstance(IUriIdentityService, new (class extends mock<IUriIdentityService>() {})());
        }
    });

    // Configure chat editor settings required by ChatEditorOptions
    const configService = instantiationService.get(IConfigurationService) as TestConfigurationService;
    void configService.setUserConfiguration('chat', {
        editor: { fontSize: 14, fontFamily: 'default', fontWeight: 'normal', lineHeight: 0, wordWrap: 'on' }
    });
    void configService.setUserConfiguration('editor', {
        fontFamily: 'monospace',
        fontLigatures: false,
        accessibilitySupport: 'off'
    });

    const textModel = disposableStore.add(
        createTextModel(
            instantiationService,
            SAMPLE_CODE,
            URI.parse('inmemory://inline-chat-zone.tsx'),
            'typescriptreact'
        )
    );

    const editor = disposableStore.add(
        instantiationService.createInstance(
            CodeEditorWidget,
            container,
            {
                automaticLayout: true,
                minimap: { enabled: false },
                lineNumbers: 'on',
                scrollBeyondLastLine: false,
                fontSize: 14,
                cursorBlinking: 'solid'
            },
            { contributions: [] } satisfies ICodeEditorWidgetOptions
        )
    );

    editor.setModel(textModel);
    focus(editor);

    const zoneWidget = disposableStore.add(
        instantiationService.createInstance(
            InlineChatZoneWidget,
            { location: ChatAgentLocation.EditorInline },
            {
                enableWorkingSet: 'implicit',
                enableImplicitContext: false,
                renderInputOnTop: false,
                renderInputToolbarBelowInput: true,
                menus: {
                    telemetrySource: 'inlineChatWidget',
                    executeToolbar: MenuId.ChatEditorInlineExecute,
                    inputSideToolbar: MenuId.ChatEditorInlineInputSide
                },
                defaultMode: ChatMode.Ask
            },
            { editor },
            () => Promise.resolve()
        )
    );

    // Match what InlineChatController does in the real product so that the
    // inline-chat-2 specific styles (toolbar layout, attachment row sizing) apply.
    zoneWidget.domNode.classList.add('inline-chat-2');

    zoneWidget.show(new Position(10, 1));

    const dummyModel = disposableStore.add(
        instantiationService.createInstance(ChatModel, undefined, {
            initialLocation: ChatAgentLocation.EditorInline,
            canUseTools: false
        })
    );
    zoneWidget.widget.chatWidget.setModel(dummyModel);
    zoneWidget.widget.chatWidget.setInputPlaceholder('Ask Copilot...');

    // Force a relayout after the initial show so that the chat widget's
    // contentHeight (which includes the toolbar row rendered below the input)
    // is fully measured and the zone widget adjusts its height accordingly.
    zoneWidget.updatePositionAndHeight(new Position(10, 1));

    if (showTerminationCard) {
        zoneWidget.showTerminationCard(
            'The agent ran into an issue and stopped. You can review the changes made so far.',
            instantiationService
        );
    }
}

export default defineThemedFixtureGroup(
    { path: 'editor/' },
    {
        InlineChatZoneWidget: defineComponentFixture({
            labels: { kind: 'screenshot', blocksCi: true },
            render: (context) => renderInlineChatZoneWidget(context, false)
        }),
        InlineChatZoneWidgetTerminated: defineComponentFixture({
            labels: { kind: 'screenshot', blocksCi: true },
            render: (context) => renderInlineChatZoneWidget(context, true)
        })
    }
);
