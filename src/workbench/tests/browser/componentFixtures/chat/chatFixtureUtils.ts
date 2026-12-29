/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAgentHostEnablementService } from '@vswork/agents/common/agentHostEnablementService.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, IObservable, observableValue } from '@vswork/core/common/observable.js';
import { extUri } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { EditSuggestionId } from '@vswork/editor/common/textModelEditSource.js';
import { IAccessibleViewService } from '@vswork/platform/accessibility/browser/accessibleView.js';
import {
    IActionViewItemFactory,
    IActionViewItemService
} from '@vswork/platform/actions/browser/actionViewItemService.js';
import { IMenu, IMenuItem, IMenuService, MenuId, MenuItemAction } from '@vswork/platform/actions/common/actions.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { ResolveSessionConfigResult } from '@vswork/platform/agentHost/common/state/protocol/commands.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { ILinkPresentationService } from '@vswork/platform/dataChannel/common/dataChannel.js';
import { IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IListService, ListService } from '@vswork/platform/list/browser/listService.js';
import {
    IMarkdownRendererService,
    MarkdownRendererService
} from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IUpdateService, StateType } from '@vswork/platform/update/common/update.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { ISharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';
import { IWorkspace, IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IViewDescriptorService } from '../../../../src/common/views.js';
import { IVoiceModeOnboardingService } from '../../../../src/contrib/agentsVoice/browser/voiceModeOnboarding.js';
import { IBrowserViewWorkbenchService } from '../../../../src/contrib/browserView/common/browserView.js';
import { IAgentHostCustomizationService } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostCustomizationService.js';
import { IAgentHostNewSessionFolderService } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostNewSessionFolderService.js';
import { IAgentHostSessionWorkingDirectoryResolver } from '../../../../src/contrib/chat/browser/agentSessions/agentHost/agentHostSessionWorkingDirectoryResolver.js';
import { IAgentSessionsService } from '../../../../src/contrib/chat/browser/agentSessions/agentSessionsService.js';
import {
    ISessionSummaryHoverService,
    SessionSummaryHoverService
} from '../../../../src/contrib/chat/browser/agentSessions/sessionSummaryHoverService.js';
import { IChatAttachmentResolveService } from '../../../../src/contrib/chat/browser/attachments/chatAttachmentResolveService.js';
import {
    ChatAttachmentWidgetRegistry,
    IChatAttachmentWidgetRegistry
} from '../../../../src/contrib/chat/browser/attachments/chatAttachmentWidgetRegistry.js';
import { IChatContextPickService } from '../../../../src/contrib/chat/browser/attachments/chatContextPickService.js';
import { IChatUserImageAttachmentService } from '../../../../src/contrib/chat/browser/attachments/chatUserImageAttachments.js';
import {
    IChatAccessibilityService,
    IChatWidget,
    IChatWidgetService
} from '../../../../src/contrib/chat/browser/chat.js';
import { IChatGoalSummaryService } from '../../../../src/contrib/chat/browser/chatGoalSummaryService.js';
import { IChatImageCarouselService } from '../../../../src/contrib/chat/browser/chatImageCarouselService.js';
import { IChatOutputRendererService } from '../../../../src/contrib/chat/browser/chatOutputItemRenderer.js';
import { ChatPetHorizontalPosition, IChatPetService } from '../../../../src/contrib/chat/browser/chatPetService.js';
import { IChatResponseFileChangesService } from '../../../../src/contrib/chat/browser/chatResponseFileChangesService.js';
import { IChatStatusItemService } from '../../../../src/contrib/chat/browser/chatStatus/chatStatusItemService.js';
import {
    ChatSubmitRequestHandlerService,
    IChatSubmitRequestHandlerService
} from '../../../../src/contrib/chat/browser/chatSubmitRequestHandlerService.js';
import { IChatContextService } from '../../../../src/contrib/chat/browser/contextContrib/chatContextService.js';
import { IChatHarnessSwitchFeedbackSurveyService } from '../../../../src/contrib/chat/browser/feedbackSurvey/chatHarnessSwitchFeedbackSurveyService.js';
import { IChatModelFeedbackSurveyService } from '../../../../src/contrib/chat/browser/feedbackSurvey/chatModelFeedbackSurveyService.js';
import { ChatSuggestedRequestService } from '../../../../src/contrib/chat/browser/sessionObserver/chatSuggestedRequestService.js';
import {
    ChatSpeechToTextState,
    IChatSpeechToTextService
} from '../../../../src/contrib/chat/browser/speechToText/chatSpeechToTextService.js';
import { IDictationOnboardingService } from '../../../../src/contrib/chat/browser/speechToText/dictationOnboarding.js';
import { IChatToolRiskAssessmentService } from '../../../../src/contrib/chat/browser/tools/chatToolRiskAssessmentService.js';
import { IVoiceSessionController } from '../../../../src/contrib/chat/browser/voiceClient/voiceSessionController.js';
import { IChatEditPresentationService } from '../../../../src/contrib/chat/browser/widget/chatContentParts/chatEditPresentation.js';
import { IChatMarkdownAnchorService } from '../../../../src/contrib/chat/browser/widget/chatContentParts/chatMarkdownAnchorService.js';
import { OpenSubagentChatActionViewItem } from '../../../../src/contrib/chat/browser/widget/chatContentParts/chatSubagentOpenChat.js';
import { DefaultChatEditPresentationService } from '../../../../src/contrib/chat/browser/widget/chatContentParts/defaultChatEditPresentation.js';
import {
    ChatPetWidgetService,
    IChatPetWidgetService
} from '../../../../src/contrib/chat/browser/widget/chatPetWidgetService.js';
import { IChatInputNoticeHubService } from '../../../../src/contrib/chat/browser/widget/input/chatInputNoticeHub.js';
import {
    IChatInputNotification,
    IChatInputNotificationService
} from '../../../../src/contrib/chat/browser/widget/input/chatInputNotificationService.js';
import { IChatDebugService } from '../../../../src/contrib/chat/common/chatDebugService.js';
import { IChatModeService } from '../../../../src/contrib/chat/common/chatModes.js';
import {
    ChatOpenDiagnosticsService,
    IChatOpenDiagnosticsService
} from '../../../../src/contrib/chat/common/chatOpenDiagnosticsService.js';
import { IChatService } from '../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatSessionsService } from '../../../../src/contrib/chat/common/chatSessionsService.js';
import { ChatSideChatService, IChatSideChatService } from '../../../../src/contrib/chat/common/chatSideChatService.js';
import { IChatThinkingTitleService } from '../../../../src/contrib/chat/common/chatThinkingTitleService.js';
import { IChatUtilityModelService } from '../../../../src/contrib/chat/common/chatUtilityModelService.js';
import { CHAT_OPEN_AGENT_HOST_CHAT_COMMAND_ID } from '../../../../src/contrib/chat/common/constants.js';
import {
    ChatSessionReviewPreferencesService,
    IChatSessionReviewPreferencesService
} from '../../../../src/contrib/chat/common/editing/chatSessionReviewPreferences.js';
import { ILanguageModelsService } from '../../../../src/contrib/chat/common/languageModels.js';
import {
    ILocalChatAvailabilityService,
    LocalChatAvailabilityService
} from '../../../../src/contrib/chat/common/localChatAvailability.js';
import {
    ChatAgentService,
    IChatAgent,
    IChatAgentNameService,
    IChatAgentService
} from '../../../../src/contrib/chat/common/participants/chatAgents.js';
import { IChatSlashCommandService } from '../../../../src/contrib/chat/common/participants/chatSlashCommands.js';
import { Target } from '../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import {
    ISessionChatPillVisibilityService,
    SessionChatPillVisibility
} from '../../../../src/contrib/chat/common/sessionChatPills.js';
import {
    IChatInputSuggestionService,
    IChatSuggestedRequestService
} from '../../../../src/contrib/chat/common/sessionObserver/chatSessionObserver.js';
import {
    IArtifactSourceGroup,
    IChatArtifacts,
    IChatArtifactsService
} from '../../../../src/contrib/chat/common/tools/chatArtifactsService.js';
import { IChatTodo, IChatTodoListService } from '../../../../src/contrib/chat/common/tools/chatTodoListService.js';
import { ILanguageModelToolsService } from '../../../../src/contrib/chat/common/tools/languageModelToolsService.js';
import { IChatLayoutService } from '../../../../src/contrib/chat/common/widget/chatLayoutService.js';
import { IChatWidgetHistoryService } from '../../../../src/contrib/chat/common/widget/chatWidgetHistoryService.js';
import { IAiEditTelemetryService } from '../../../../src/contrib/editTelemetry/browser/telemetry/aiEditTelemetry/aiEditTelemetryService.js';
import { IExtensionsWorkbenchService } from '../../../../src/contrib/extensions/common/extensions.js';
import { ISCMService } from '../../../../src/contrib/scm/common/scm.js';
import { IScreenshotToolService } from '../../../../src/contrib/screenshotTool/browser/screenshotTool.js';
import { IWorkbenchAssignmentService } from '../../../../src/services/assignment/common/assignmentService.js';
import {
    ChatEntitlement,
    IChatEntitlementService
} from '../../../../src/services/chat/common/chatEntitlementService.js';
import { IDecorationsService } from '../../../../src/services/decorations/common/decorations.js';
import { IEditorResolverService } from '../../../../src/services/editor/common/editorResolverService.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { IExtensionService } from '../../../../src/services/extensions/common/extensions.js';
import { IHostService } from '../../../../src/services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../../../../src/services/layout/browser/layoutService.js';
import { ILifecycleService } from '../../../../src/services/lifecycle/common/lifecycle.js';
import { INotebookDocumentService } from '../../../../src/services/notebook/common/notebookDocumentService.js';
import { IPathService } from '../../../../src/services/path/common/pathService.js';
import { IRemoteAgentService } from '../../../../src/services/remote/common/remoteAgentService.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import { MockChatModelFeedbackSurveyService } from '../../../contrib/chat/browser/feedbackSurvey/mockChatModelFeedbackSurveyService.js';
import { MockChatService } from '../../../contrib/chat/common/chatService/mockChatService.js';
import { MockChatModeService } from '../../../contrib/chat/common/mockChatModeService.js';
import { TestPathService, TestProgressService, TestRemoteAgentService } from '../../workbenchTestServices.js';
import { registerWorkbenchServices, ServiceRegistration } from '../fixtureUtils.js';

export function registerSubagentFixtureServices(reg: ServiceRegistration): void {
    reg.define(ISessionSummaryHoverService, SessionSummaryHoverService);
    reg.defineInstance(
        IExtensionsWorkbenchService,
        new (class extends mock<IExtensionsWorkbenchService>() {
            override getExtensions() {
                return Promise.resolve([]);
            }
        })()
    );
    reg.defineInstance(
        IActionViewItemService,
        new (class extends mock<IActionViewItemService>() {
            override readonly onDidChange = Event.None;
            override lookUp(menu: MenuId, commandId: string | MenuId): IActionViewItemFactory | undefined {
                return menu === MenuId.ChatSubagentContent && commandId === CHAT_OPEN_AGENT_HOST_CHAT_COMMAND_ID
                    ? (action, options, service) =>
                          service.createInstance(OpenSubagentChatActionViewItem, undefined, action, options, true)
                    : undefined;
            }
        })()
    );
}

/**
 * A minimal IMenuService implementation backed by an in-memory map. Tests can
 * register menu items with addItem() before the component renders the menu.
 */
export class FixtureMenuService implements IMenuService {
    declare readonly _serviceBrand: undefined;
    private readonly _items = new Map<string, IMenuItem[]>();
    constructor(
        @IContextKeyService private readonly _contextKeyService: IContextKeyService,
        @ICommandService private readonly _commandService: ICommandService
    ) {}
    addItem(menuId: MenuId, item: IMenuItem): void {
        const key = menuId.id;
        let items = this._items.get(key);
        if (!items) {
            items = [];
            this._items.set(key, items);
        }
        items.push(item);
    }
    createMenu(id: MenuId): IMenu {
        const actions: [string, MenuItemAction[]][] = [];
        for (const item of this._items.get(id.id) ?? []) {
            const group = item.group ?? '';
            let entry = actions.find((a) => a[0] === group);
            if (!entry) {
                entry = [group, []];
                actions.push(entry);
            }
            entry[1].push(
                new MenuItemAction(
                    item.command,
                    item.alt,
                    {},
                    undefined,
                    undefined,
                    this._contextKeyService,
                    this._commandService
                )
            );
        }
        return { onDidChange: Event.None, dispose() {}, getActions: () => actions };
    }
    getMenuActions() {
        return [];
    }
    getMenuContexts() {
        return new Set<string>();
    }
    resetHiddenStates() {}
}

export interface IChatFixtureServicesOptions {
    /** Observable backing IChatArtifactsService.getArtifacts().artifactGroups. */
    readonly artifactGroups?: IObservable<readonly IArtifactSourceGroup[]>;
    /** Initial todos returned from IChatTodoListService.getTodos(). */
    readonly todos?: readonly IChatTodo[];
    /** Active notification returned from IChatInputNotificationService. */
    readonly notification?: IChatInputNotification;
    /** Resolved Agent Host session configuration used by real chat input picker fixtures. */
    readonly agentHostSessionConfig?: ResolveSessionConfigResult;
}

/**
 * Registers the wide set of service mocks needed to instantiate chat widgets
 * (input part, list widget, content parts). All of these are no-op mocks
 * suitable for fixtures.
 *
 * Callers can override any service by registering it again after this call.
 */
export function registerChatFixtureServices(reg: ServiceRegistration, options: IChatFixtureServicesOptions = {}): void {
    registerWorkbenchServices(reg);
    reg.define(IMenuService, FixtureMenuService);
    reg.define(IChatSuggestedRequestService, ChatSuggestedRequestService);
    reg.defineInstance(
        IChatInputSuggestionService,
        new (class extends mock<IChatInputSuggestionService>() {
            override claimAnswerSurface() {
                return {
                    answer: undefined,
                    onDidChangeAnswer: Event.None,
                    reportInteraction: () => {},
                    submit: () => {},
                    bindAnswerBox: () => Disposable.None,
                    focusAnswer: () => {},
                    dispose: () => {}
                };
            }
        })()
    );
    reg.define(ISessionChatPillVisibilityService, SessionChatPillVisibility);
    reg.define(IChatSessionReviewPreferencesService, ChatSessionReviewPreferencesService);
    reg.define(IChatEditPresentationService, DefaultChatEditPresentationService);
    reg.define(IMarkdownRendererService, MarkdownRendererService);
    reg.define(IListService, ListService);
    reg.defineInstance(IChatModelFeedbackSurveyService, new MockChatModelFeedbackSurveyService());
    reg.defineInstance(IChatHarnessSwitchFeedbackSurveyService, { _serviceBrand: undefined, prompt: () => {} });
    reg.defineInstance(
        ILinkPresentationService,
        new (class extends mock<ILinkPresentationService>() {
            override getLinkPresentationRule() {
                return undefined;
            }
            override createLinkPresentationWatcher() {
                return undefined;
            }
        })()
    );

    reg.defineInstance(
        IDecorationsService,
        new (class extends mock<IDecorationsService>() {
            override onDidChangeDecorations = Event.None;
        })()
    );
    reg.defineInstance(
        IBrowserViewWorkbenchService,
        new (class extends mock<IBrowserViewWorkbenchService>() {
            override readonly onDidChangeBrowserViews = Event.None;
            override getKnownBrowserViews() {
                return new Map();
            }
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
            override onDidFilesChange = Event.None;
            override onDidRunOperation = Event.None;
            override hasProvider() {
                return false;
            }
            // Attached files and folders are watched for changes.
            override createWatcher() {
                return { onDidChange: Event.None, dispose: () => {} };
            }
        })()
    );
    reg.defineInstance(
        IEditorResolverService,
        new (class extends mock<IEditorResolverService>() {
            override getEditors() {
                return [];
            }
        })()
    );
    reg.defineInstance(
        IEditorService,
        new (class extends mock<IEditorService>() {
            override onDidActiveEditorChange = Event.None;
            override openEditor() {
                return Promise.resolve(undefined);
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
    reg.defineInstance(IRemoteAgentService, new TestRemoteAgentService());
    reg.defineInstance(
        IWorkbenchAssignmentService,
        new (class extends mock<IWorkbenchAssignmentService>() {
            override getCurrentExperiments() {
                return Promise.resolve([]);
            }
            override getTreatment() {
                return Promise.resolve(undefined);
            }
            override onDidRefetchAssignments = Event.None;
        })()
    );
    reg.defineInstance(
        IWorkspaceContextService,
        new (class extends mock<IWorkspaceContextService>() {
            override onDidChangeWorkspaceFolders = Event.None;
            override onDidChangeWorkbenchScope = Event.None;
            override getWorkbenchScope() {
                return undefined;
            }
            override getWorkspace(): IWorkspace {
                return testIWorkspace({ id: '', folders: [], configuration: undefined });
            }
        })()
    );
    // `getContainer` stands in for the workbench container that widgets use to host
    // overflow nodes (suggest widget, post-paste selector); the fixture document body
    // is the closest equivalent.
    reg.defineInstance(
        IWorkbenchLayoutService,
        new (class extends mock<IWorkbenchLayoutService>() {
            override readonly mainContainer = document.body;
            override onDidChangePartVisibility = Event.None;
            override onDidChangeWindowMaximized = Event.None;
            override isVisible() {
                return true;
            }
            override getContainer(targetWindow: Window): HTMLElement {
                return targetWindow.document.body;
            }
        })()
    );
    reg.defineInstance(
        IHostService,
        new (class extends mock<IHostService>() {
            override readonly hasFocus = true;
            override readonly onDidChangeFocus = Event.None;
            override readonly onDidChangeActiveWindow = Event.None;
        })()
    );
    reg.defineInstance(
        IViewDescriptorService,
        new (class extends mock<IViewDescriptorService>() {
            override onDidChangeLocation = Event.None;
        })()
    );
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
    reg.defineInstance(IFileDialogService, new (class extends mock<IFileDialogService>() {})());
    reg.defineInstance(IProgressService, new TestProgressService());
    reg.defineInstance(IProductService, new (class extends mock<IProductService>() {})());
    reg.defineInstance(
        IUpdateService,
        new (class extends mock<IUpdateService>() {
            override onStateChange = Event.None;
            override get state() {
                return { type: StateType.Uninitialized as const };
            }
        })()
    );
    reg.defineInstance(
        IUriIdentityService,
        new (class extends mock<IUriIdentityService>() {
            override readonly extUri = extUri;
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
    reg.defineInstance(
        ISharedWebContentExtractorService,
        new (class extends mock<ISharedWebContentExtractorService>() {})()
    );
    reg.defineInstance(
        IAccessibleViewService,
        new (class extends mock<IAccessibleViewService>() {
            override getOpenAriaHint() {
                return null;
            }
        })()
    );

    // Chat services
    reg.define(
        IChatAgentService,
        class FixtureChatAgentService extends ChatAgentService {
            override getDefaultAgent(): IChatAgent {
                return { fullName: 'GitHub Copilot', id: 'githubCopilot', metadata: {} } as unknown as IChatAgent;
            }
        }
    );
    reg.defineInstance(
        IChatAgentNameService,
        new (class extends mock<IChatAgentNameService>() {
            override getAgentNameRestriction() {
                return true;
            }
        })()
    );
    reg.define(IChatService, MockChatService);
    reg.define(IChatSideChatService, ChatSideChatService);
    // Further services a full chat widget reads, such as the one hosted by the Agents window composer.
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
        IChatLayoutService,
        new (class extends mock<IChatLayoutService>() {
            override readonly fontFamily = observableValue<string | null>('fontFamily', null);
            override readonly fontSize = observableValue('fontSize', 13);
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
    reg.defineInstance(
        ILifecycleService,
        new (class extends mock<ILifecycleService>() {
            override readonly onBeforeShutdown = Event.None;
            override readonly onWillShutdown = Event.None;
            override readonly onDidShutdown = Event.None;
            override readonly onShutdownVeto = Event.None;
        })()
    );
    reg.defineInstance(IChatGoalSummaryService, new (class extends mock<IChatGoalSummaryService>() {})());
    reg.defineInstance(
        IScreenshotToolService,
        new (class extends mock<IScreenshotToolService>() {
            override getEditableAttachment() {
                return undefined;
            }
        })()
    );
    reg.defineInstance(
        IVoiceSessionController,
        new (class extends mock<IVoiceSessionController>() {
            override readonly targetSession = constObservable<URI | undefined>(undefined);
            override readonly hasDraftTarget = constObservable(false);
        })()
    );
    reg.defineInstance(
        IChatPetService,
        new (class extends mock<IChatPetService>() {
            override readonly enabled = observableValue('chatPetEnabled', false);
            override readonly color = observableValue('chatPetColor', 'stable' as const);
            override readonly scale = observableValue('chatPetScale', 1);
            override readonly unlockedAchievements = observableValue('chatPetUnlockedAchievements', []);
            override readonly unseenAchievements = observableValue('chatPetUnseenAchievements', []);
            override readonly selectedAccessory = observableValue('chatPetSelectedAccessory', undefined);
            override readonly onDidUnlockAchievement = Event.None;
            override readonly horizontalPosition = observableValue<ChatPetHorizontalPosition | undefined>(
                'chatPetHorizontalPosition',
                undefined
            );
            override getWindowColor() {
                return this.color;
            }
            override getWindowAccessory() {
                return this.selectedAccessory;
            }
            override toggle() {
                return false;
            }
            override setColor() {}
            override setScale(scale: number) {
                this.scale.set(scale, undefined);
            }
            override resetScale() {
                this.scale.set(1, undefined);
            }
            override unlockAchievement() {
                return false;
            }
            override markAchievementSeen() {
                return false;
            }
            override setAccessory() {}
            override resetAchievements() {}
            override setHorizontalPosition(position: ChatPetHorizontalPosition) {
                this.horizontalPosition.set(position, undefined);
            }
        })()
    );
    reg.defineInstance(
        IChatWidgetService,
        new (class extends mock<IChatWidgetService>() {
            override readonly lastFocusedWidget = undefined;
            override readonly onDidAddWidget = Event.None;
            override readonly onDidRemoveWidget = Event.None;
            override readonly onDidBackgroundSession = Event.None;
            override readonly onDidChangeFocusedWidget = Event.None;
            override readonly onDidChangeWidgetVisibility = Event.None;
            override readonly onDidChangeFocusedSession = Event.None;
            override getAllWidgets(): readonly IChatWidget[] {
                return [];
            }
            override getWidgetByInputUri() {
                return undefined;
            }
            override getWidgetBySessionResource() {
                return undefined;
            }
            override getWidgetsByLocations() {
                return [];
            }
            override register() {
                return { dispose() {} };
            }
        })()
    );
    reg.define(IChatPetWidgetService, ChatPetWidgetService);
    reg.define(IChatOpenDiagnosticsService, ChatOpenDiagnosticsService);
    reg.defineInstance(
        IChatAccessibilityService,
        new (class extends mock<IChatAccessibilityService>() {
            override acceptRequest() {}
            override disposeRequest() {}
            override acceptResponse() {}
            override acceptElicitation() {}
        })()
    );
    reg.defineInstance(
        IChatResponseFileChangesService,
        new (class extends mock<IChatResponseFileChangesService>() {
            override registerProvider() {
                return Disposable.None;
            }
            override getChangesForRequest() {
                return undefined;
            }
            override getFileEditsForRequest() {
                return undefined;
            }
            override openChangesForRequest() {}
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
        IChatSpeechToTextService,
        new (class extends mock<IChatSpeechToTextService>() {
            override readonly onDidChangeState = Event.None;
            override readonly onDidChangePreparingModel = Event.None;
            override readonly state = ChatSpeechToTextState.Idle;
            override readonly isPreparingModel = false;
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
        IWorkbenchEnvironmentService,
        new (class extends mock<IWorkbenchEnvironmentService>() {
            override readonly isExtensionDevelopment = false;
            override readonly isBuilt = true;
            override readonly isSessionsWindow = false;
        })()
    );
    reg.defineInstance(
        IChatSessionsService,
        new (class extends mock<IChatSessionsService>() {
            override getAllChatSessionContributions() {
                return [];
            }
            override getChatSessionContribution() {
                return undefined;
            }
            override readonly onDidChangeSessionOptions = Event.None;
            override readonly onDidChangeOptionGroups = Event.None;
            override readonly onDidChangeAvailability = Event.None;
            override getCustomAgentTargetForSessionType() {
                return Target.Undefined;
            }
            override requiresCustomModelsForSessionType() {
                return false;
            }
            override supportsAutoModelForSessionType() {
                return false;
            }
            override getOptionGroupsForSessionType() {
                return [];
            }
            override supportsDelegationForSessionType() {
                return false;
            }
            override getSessionOption() {
                return undefined;
            }
            override getCapabilitiesForSessionType() {
                return undefined;
            }
            override getChatInputCompletionTriggerCharacters() {
                return Promise.resolve([]);
            }
            override resolveChatResponseUri(_sessionResource: URI, href: string) {
                return href;
            }
            override sessionSupportsFork() {
                return false;
            }
            override sessionSupportsSideChat() {
                return false;
            }
        })()
    );
    reg.defineInstance(
        IChatEntitlementService,
        new (class extends mock<IChatEntitlementService>() {
            override readonly quotas = {};
            override readonly onDidChangeQuotaRemaining = Event.None;
            override readonly onDidChangeUsageBasedBilling = Event.None;
            override readonly onDidChangeEntitlement = Event.None;
            override readonly onDidChangeSentiment = Event.None;
            override readonly onDidChangeAnonymous = Event.None;
            // A signed-in, set-up user so the picker renders normally (no Restricted /
            // Sign In state) in fixtures.
            override readonly entitlement = ChatEntitlement.Pro;
            override readonly sentiment = { completed: true, installed: true };
            override readonly sentimentObs = constObservable(this.sentiment);
            override readonly anonymous = false;
            override readonly hasByokModels = false;
        })()
    );
    reg.defineInstance(IChatModeService, new MockChatModeService());
    reg.defineInstance(
        ILanguageModelsService,
        new (class extends mock<ILanguageModelsService>() {
            override onDidChangeLanguageModels = Event.None;
            override onDidChangeLanguageModelVendors = Event.None;
            override onDidChangeModelVisibility = Event.None;
            override getLanguageModelIds() {
                return [];
            }
            override lookupLanguageModel() {
                return undefined;
            }
            override getVendors() {
                return [];
            }
            override hasResolvedVendor() {
                return false;
            }
            override getModelConfiguration() {
                return undefined;
            }
            override getModelConfigurationActions() {
                return [];
            }
        })()
    );
    reg.defineInstance(
        ILanguageModelToolsService,
        new (class extends mock<ILanguageModelToolsService>() {
            override onDidChangeTools = Event.None;
            override onDidPrepareToolCallBecomeUnresponsive = Event.None;
            override getTools() {
                return [];
            }
        })()
    );
    reg.defineInstance(
        IChatToolRiskAssessmentService,
        new (class extends mock<IChatToolRiskAssessmentService>() {
            override isEnabled() {
                return false;
            }
            override getCached() {
                return undefined;
            }
            override assess() {
                return Promise.resolve(undefined);
            }
        })()
    );
    reg.defineInstance(
        IChatUtilityModelService,
        new (class extends mock<IChatUtilityModelService>() {
            override sendRequest() {
                return Promise.resolve(undefined);
            }
        })()
    );
    reg.defineInstance(
        IChatThinkingTitleService,
        new (class extends mock<IChatThinkingTitleService>() {
            override getCachedTitle() {
                return undefined;
            }
            override generateTitle() {
                return Promise.resolve(undefined);
            }
        })()
    );
    reg.defineInstance(IChatContextService, new (class extends mock<IChatContextService>() {})());
    reg.defineInstance(
        IChatContextPickService,
        new (class extends mock<IChatContextPickService>() {
            override readonly items = [];
            override registerChatContextItem() {
                return Disposable.None;
            }
        })()
    );
    // Needed whenever chat markdown contains a code block; returns no custom renderer so
    // code blocks fall back to the normal editor-backed CodeBlockPart.
    reg.defineInstance(
        IChatOutputRendererService,
        new (class extends mock<IChatOutputRendererService>() {
            override hasCodeBlockRenderer() {
                return false;
            }
        })()
    );
    // Chat code blocks generate a suggestion id for edit telemetry when the response completes.
    reg.defineInstance(
        IAiEditTelemetryService,
        new (class extends mock<IAiEditTelemetryService>() {
            override createSuggestionId() {
                return EditSuggestionId.newId();
            }
        })()
    );
    reg.define(IChatAttachmentWidgetRegistry, ChatAttachmentWidgetRegistry);
    reg.defineInstance(
        IChatAttachmentResolveService,
        new (class extends mock<IChatAttachmentResolveService>() {
            override resolveDirectoryImages() {
                return Promise.resolve([]);
            }
            override countDirectoryImages() {
                return Promise.resolve(0);
            }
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
    reg.defineInstance(IChatImageCarouselService, new (class extends mock<IChatImageCarouselService>() {})());
    reg.defineInstance(
        IChatMarkdownAnchorService,
        new (class extends mock<IChatMarkdownAnchorService>() {
            override register() {
                return { dispose() {} };
            }
        })()
    );
    reg.defineInstance(
        IChatInputNotificationService,
        new (class extends mock<IChatInputNotificationService>() {
            override readonly onDidChange = Event.None;
            override getActiveNotification(filter?: (notification: IChatInputNotification) => boolean) {
                const notification = options.notification;
                return notification && (!filter || filter(notification)) ? notification : undefined;
            }
            override announceRendered() {}
        })()
    );
    reg.defineInstance(IChatSubmitRequestHandlerService, new ChatSubmitRequestHandlerService());
    reg.defineInstance(
        IChatStatusItemService,
        new (class extends mock<IChatStatusItemService>() {
            override readonly onDidChange = Event.None;
            override setOrUpdateEntry() {}
            override deleteEntry() {}
            override getEntries() {
                return [];
            }
        })()
    );
    reg.defineInstance(
        IAgentSessionsService,
        new (class extends mock<IAgentSessionsService>() {
            override readonly model = new (class extends mock<IAgentSessionsService['model']>() {
                override readonly onDidChangeSessions = Event.None;
            })();
            override getSession() {
                return undefined;
            }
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
            override getDefaultFolder() {
                return undefined;
            }
            override resolveNewSessionPrimary() {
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

    const artifactGroups =
        options.artifactGroups ?? observableValue<readonly IArtifactSourceGroup[]>('artifactGroups', []);
    reg.defineInstance(
        IChatArtifactsService,
        new (class extends mock<IChatArtifactsService>() {
            override getArtifacts(): IChatArtifacts {
                return new (class extends mock<IChatArtifacts>() {
                    override readonly artifactGroups = artifactGroups;
                    override setAgentArtifacts() {}
                    override clearAgentArtifacts() {}
                    override clearSubagentArtifacts() {}
                    override migrate() {}
                })();
            }
        })()
    );

    const todos = [...(options.todos ?? [])];
    reg.defineInstance(
        IChatTodoListService,
        new (class extends mock<IChatTodoListService>() {
            override readonly onDidUpdateTodos = Event.None;
            override getTodos() {
                return [...todos];
            }
            override setTodos() {}
            override migrateTodos() {}
        })()
    );
}

/**
 * Makes script-driven fixture animations honor the same motion classes as CSS animations.
 */
export class FixtureMotionAccessibilityService extends TestAccessibilityService {
    override onDidChangeReducedMotion: Event<void>;
    constructor(
        private readonly container: HTMLElement,
        store: DisposableStore
    ) {
        super();
        const onDidChangeReducedMotion = store.add(new Emitter<void>());
        this.onDidChangeReducedMotion = onDidChangeReducedMotion.event;
        const observer = new MutationObserver(() => onDidChangeReducedMotion.fire());
        for (let element: HTMLElement | null = container; element; element = element.parentElement) {
            observer.observe(element, { attributes: true, attributeFilter: ['class'] });
        }
        store.add(toDisposable(() => observer.disconnect()));
    }

    override isMotionReduced(): boolean {
        return (
            !this.container.closest('.monaco-enable-motion') ||
            !!this.container.closest('.monaco-reduce-motion, .disable-animations')
        );
    }
}
