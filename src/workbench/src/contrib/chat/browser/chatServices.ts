/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "../../../services/agentHost/browser/localModelService.js";
import {
  InstantiationType,
  registerSingleton,
} from "@vswork/platform/instantiation/common/extensions.js";
import {
  AgentNetworkFilterService,
  IAgentNetworkFilterService,
} from "@vswork/platform/networkFilter/common/networkFilterService.js";
import { IChatVariablesService } from "../common/attachments/chatVariables.js";
import { IChatDebugService } from "../common/chatDebugService.js";
import { ChatDebugServiceImpl } from "../common/chatDebugServiceImpl.js";
import { ChatModeService, IChatModeService } from "../common/chatModes.js";
import { IChatService } from "../common/chatService/chatService.js";
import {
  ChatRequestOriginService,
  IChatRequestOriginService,
} from "../common/chatRequestOrigin.js";
import { ChatService } from "../common/chatService/chatServiceImpl.js";
import {
  ChatSideChatService,
  IChatSideChatService,
} from "../common/chatSideChatService.js";
import {
  CodeMapperService,
  ICodeMapperService,
} from "../common/editing/chatCodeMapperService.js";
import { IChatEditingService } from "../common/editing/chatEditingService.js";
import {
  ChatSessionReviewPreferencesService,
  IChatSessionReviewPreferencesService,
} from "../common/editing/chatSessionReviewPreferences.js";
import {
  ILanguageModelIgnoredFilesService,
  LanguageModelIgnoredFilesService,
} from "../common/ignoredFiles.js";
import {
  ILanguageModelsService,
  LanguageModelsService,
} from "../common/languageModels.js";
import {
  ChatTransferService,
  IChatTransferService,
} from "../common/model/chatTransferService.js";
import {
  ChatAgentNameService,
  ChatAgentService,
  IChatAgentNameService,
  IChatAgentService,
} from "../common/participants/chatAgents.js";
import {
  ChatSlashCommandService,
  IChatSlashCommandService,
} from "../common/participants/chatSlashCommands.js";
import {
  ISessionChatPillVisibilityService,
  SessionChatPillVisibility,
} from "../common/sessionChatPills.js";
import { IAgentPluginService } from "../common/plugins/agentPluginService.js";
import { ICustomizationMigrationService } from "../common/promptSyntax/service/customizationMigrationService.js";
import {
  CustomizationMigrationTelemetryService,
  ICustomizationMigrationTelemetryService,
} from "../common/promptSyntax/service/customizationMigrationTelemetryService.js";
import { CustomizationMigrationService } from "./aiCustomization/customizationMigrationServiceImpl.js";
import { IPromptsService } from "../common/promptSyntax/service/promptsService.js";
import { PromptsService } from "../common/promptSyntax/service/promptsServiceImpl.js";
import { IChatExtensionCustomizationsService } from "../common/promptSyntax/service/chatExtensionCustomizationsService.js";
import { ChatExtensionCustomizationsService } from "../common/promptSyntax/service/chatExtensionCustomizationsServiceImpl.js";
import {
  IAgenticSkillsService,
  NullAgenticSkillsService,
} from "../common/promptSyntax/service/agenticSkillsService.js";
import {
  ChatArtifactsService,
  IChatArtifactsService,
} from "../common/tools/chatArtifactsService.js";
import {
  ChatTodoListService,
  IChatTodoListService,
} from "../common/tools/chatTodoListService.js";
import { ILanguageModelToolsConfirmationService } from "../common/tools/languageModelToolsConfirmationService.js";
import { ILanguageModelToolsService } from "../common/tools/languageModelToolsService.js";
import {
  IVoiceChatService,
  VoiceChatService,
} from "../common/voiceChatService.js";
import { IChatLayoutService } from "../common/widget/chatLayoutService.js";
import {
  ChatResponseResourceFileSystemProvider,
  IChatResponseResourceFileSystemProvider,
} from "../common/widget/chatResponseResourceFileSystemProvider.js";
import {
  ChatWidgetHistoryService,
  IChatWidgetHistoryService,
} from "../common/widget/chatWidgetHistoryService.js";
import {
  ChatHarnessSwitchFeedbackSurveyService,
  IChatHarnessSwitchFeedbackSurveyService,
} from "./feedbackSurvey/chatHarnessSwitchFeedbackSurveyService.js";
import {
  ChatModelFeedbackSurveyService,
  IChatModelFeedbackSurveyService,
} from "./feedbackSurvey/chatModelFeedbackSurveyService.js";
import {
  ChatGoalSummaryService,
  IChatGoalSummaryService,
} from "./chatGoalSummaryService.js";
import {
  ChatUtilityModelService,
  IChatUtilityModelService,
} from "../common/chatUtilityModelService.js";
import {
  ChatThinkingTitleService,
  IChatThinkingTitleService,
} from "../common/chatThinkingTitleService.js";
import {
  CustomizationsTelemetryService,
  ICustomizationsTelemetryService,
} from "./aiCustomization/customizationsTelemetryService.js";
import {
  ChatSubmitRequestHandlerService,
  IChatSubmitRequestHandlerService,
} from "./chatSubmitRequestHandlerService.js";
import {
  ChatSpeechToTextService,
  IChatSpeechToTextService,
} from "./speechToText/chatSpeechToTextService.js";
import {
  IVoiceCodeTranscriptionClient,
  VoiceCodeTranscriptionClient,
} from "./speechToText/voiceCodeTranscriptionClient.js";
import {
  ChatToolRiskAssessmentService,
  IChatToolRiskAssessmentService,
} from "./tools/chatToolRiskAssessmentService.js";
import "./voiceClient/micCaptureService.js";
import "./voiceClient/ttsPlaybackService.js";
import "./voiceClient/voiceClientService.js";
import "./voiceClient/voiceSessionController.js";
import "./voiceClient/voiceToolDispatchService.js";
import "./voiceInputMode/voiceInputMode.js";
import { ChatAccessibilityService } from "./accessibility/chatAccessibilityService.js";
import "./aiCustomization/aiCustomizationItemsModel.js";
import "./aiCustomization/aiCustomizationWorkspaceService.js";
import "./aiCustomization/customizationHarnessService.js";
import {
  ChatAttachmentResolveService,
  IChatAttachmentResolveService,
} from "./attachments/chatAttachmentResolveService.js";
import {
  ChatContextPickService,
  IChatContextPickService,
} from "./attachments/chatContextPickService.js";
import {
  IChatAccessibilityService,
  IChatCodeBlockContextProviderService,
  IChatPasteTargetService,
  IChatWidgetService,
  IQuickChatService,
} from "./chat.js";
import { ChatEditingService } from "./chatEditing/chatEditingServiceImpl.js";
import { LanguageModelsConfigurationService } from "./languageModelsConfigurationService.js";
import {
  ChatMarkdownAnchorService,
  IChatMarkdownAnchorService,
} from "./widget/chatContentParts/chatMarkdownAnchorService.js";
import { ChatLayoutService } from "./widget/chatLayoutService.js";
import "./widget/input/chatInputNoticeHub.js";
import "./widget/input/chatInputNotificationService.js";
import { ILanguageModelsConfigurationService } from "../common/languageModelsConfiguration.js";
import { IAgentPluginRepositoryService } from "../common/plugins/agentPluginRepositoryService.js";
import {
  AgentPluginEnablementService,
  IAgentPluginEnablementService,
} from "../common/plugins/agentPluginEnablement.js";
import { AgentPluginService } from "../common/plugins/agentPluginServiceImpl.js";
import { IPluginGitService } from "../common/plugins/pluginGitService.js";
import { IPluginInstallService } from "../common/plugins/pluginInstallService.js";
import {
  IPluginMarketplaceService,
  PluginMarketplaceService,
} from "../common/plugins/pluginMarketplaceService.js";
import {
  IWorkspacePluginSettingsService,
  WorkspacePluginSettingsService,
} from "../common/plugins/workspacePluginSettingsService.js";
import { IToolResultCompressor } from "../common/tools/toolResultCompressor.js";
import { AgentPluginRepositoryService } from "./agentPluginRepositoryService.js";
import {
  AgentHostImportConversationStore,
  IAgentHostImportConversationStore,
} from "./agentSessions/agentHost/agentHostImportConversationStore.js";
import {
  ISessionSummaryHoverService,
  SessionSummaryHoverService,
} from "./agentSessions/sessionSummaryHoverService.js";
import { ChatPasteTargetService } from "./attachments/chatPasteTargetService.js";
import { ChatVariablesService } from "./attachments/chatVariables.js";
import {
  ChatImageCarouselService,
  IChatImageCarouselService,
} from "./chatImageCarouselService.js";
import {
  ChatOutputRendererService,
  IChatOutputRendererService,
} from "./chatOutputItemRenderer.js";
import { ChatPetService, IChatPetService } from "./chatPetService.js";
import {
  ChatPetWidgetService,
  IChatPetWidgetService,
} from "./widget/chatPetWidgetService.js";
import {
  ChatMicrosoftSignInProbeService,
  IChatMicrosoftSignInProbeService,
} from "./chatSetup/chatSetupMicrosoftProbe.js";
import { ChatTipService, IChatTipService } from "./chatTipService.js";
import { ChatCodeBlockContextProviderService } from "./codeBlockContextProviderService.js";
import {
  IPlanReviewFeedbackService,
  PlanReviewFeedbackService,
} from "./planReviewFeedback/planReviewFeedbackService.js";
import { BrowserPluginGitCommandService } from "./pluginGitCommandService.js";
import { PluginInstallService } from "./pluginInstallService.js";
import { LanguageModelToolsConfirmationService } from "./tools/languageModelToolsConfirmationService.js";
import { LanguageModelToolsService } from "./tools/languageModelToolsService.js";
import { ToolResultCompressorService } from "./tools/toolResultCompressorService.js";
import { ChatWidgetService } from "./widget/chatWidgetService.js";
import {
  IChatSuggestedRequestService,
  IChatInputSuggestionService,
  IChatSessionAttentionService,
} from "../common/sessionObserver/chatSessionObserver.js";
import { ChatSuggestedRequestService } from "./sessionObserver/chatSuggestedRequestService.js";
import { ChatInputSuggestionService } from "./sessionObserver/chatInputSuggestionService.js";
import { ChatSessionAttentionService } from "./sessionObserver/chatSessionAttentionService.js";
import { IChatViewHostService } from "./chatViewHost.js";
import { ChatViewHostService } from "./widgetHosts/viewPane/chatViewHostService.js";
import { QuickChatService } from "./widgetHosts/chatQuick.js";
import {
  IAgentSessionsService,
  AgentSessionsService,
} from "./agentSessions/agentSessionsService.js";

registerSingleton(
  IChatResponseResourceFileSystemProvider,
  ChatResponseResourceFileSystemProvider,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSpeechToTextService,
  ChatSpeechToTextService,
  InstantiationType.Delayed,
);
registerSingleton(
  IVoiceCodeTranscriptionClient,
  VoiceCodeTranscriptionClient,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatTransferService,
  ChatTransferService,
  InstantiationType.Delayed,
);
registerSingleton(IChatService, ChatService, InstantiationType.Delayed);
registerSingleton(
  IChatWidgetService,
  ChatWidgetService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSuggestedRequestService,
  ChatSuggestedRequestService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatInputSuggestionService,
  ChatInputSuggestionService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSessionAttentionService,
  ChatSessionAttentionService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatViewHostService,
  ChatViewHostService,
  InstantiationType.Delayed,
);
registerSingleton(
  ISessionChatPillVisibilityService,
  SessionChatPillVisibility,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSessionReviewPreferencesService,
  ChatSessionReviewPreferencesService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatPasteTargetService,
  ChatPasteTargetService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSideChatService,
  ChatSideChatService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatRequestOriginService,
  ChatRequestOriginService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatHarnessSwitchFeedbackSurveyService,
  ChatHarnessSwitchFeedbackSurveyService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatModelFeedbackSurveyService,
  ChatModelFeedbackSurveyService,
  InstantiationType.Delayed,
);
registerSingleton(IChatPetService, ChatPetService, InstantiationType.Delayed);
registerSingleton(
  IChatPetWidgetService,
  ChatPetWidgetService,
  InstantiationType.Delayed,
);
registerSingleton(
  IQuickChatService,
  QuickChatService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatAccessibilityService,
  ChatAccessibilityService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatWidgetHistoryService,
  ChatWidgetHistoryService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguageModelsConfigurationService,
  LanguageModelsConfigurationService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguageModelsService,
  LanguageModelsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSlashCommandService,
  ChatSlashCommandService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatAgentService,
  ChatAgentService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatAgentNameService,
  ChatAgentNameService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatVariablesService,
  ChatVariablesService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentPluginEnablementService,
  AgentPluginEnablementService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentPluginService,
  AgentPluginService,
  InstantiationType.Delayed,
);
registerSingleton(
  IPluginMarketplaceService,
  PluginMarketplaceService,
  InstantiationType.Delayed,
);
registerSingleton(
  IWorkspacePluginSettingsService,
  WorkspacePluginSettingsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentPluginRepositoryService,
  AgentPluginRepositoryService,
  InstantiationType.Delayed,
);
registerSingleton(
  IPluginGitService,
  BrowserPluginGitCommandService,
  InstantiationType.Delayed,
);
registerSingleton(
  IPluginInstallService,
  PluginInstallService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguageModelToolsService,
  LanguageModelToolsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IToolResultCompressor,
  ToolResultCompressorService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguageModelToolsConfirmationService,
  LanguageModelToolsConfirmationService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatToolRiskAssessmentService,
  ChatToolRiskAssessmentService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatGoalSummaryService,
  ChatGoalSummaryService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatSubmitRequestHandlerService,
  ChatSubmitRequestHandlerService,
  InstantiationType.Delayed,
);
registerSingleton(
  IVoiceChatService,
  VoiceChatService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatCodeBlockContextProviderService,
  ChatCodeBlockContextProviderService,
  InstantiationType.Delayed,
);
registerSingleton(
  ICodeMapperService,
  CodeMapperService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatEditingService,
  ChatEditingService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatMarkdownAnchorService,
  ChatMarkdownAnchorService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatUtilityModelService,
  ChatUtilityModelService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatThinkingTitleService,
  ChatThinkingTitleService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentNetworkFilterService,
  AgentNetworkFilterService,
  InstantiationType.Delayed,
);
registerSingleton(
  ILanguageModelIgnoredFilesService,
  LanguageModelIgnoredFilesService,
  InstantiationType.Delayed,
);
registerSingleton(IPromptsService, PromptsService, InstantiationType.Delayed);
registerSingleton(
  IChatExtensionCustomizationsService,
  ChatExtensionCustomizationsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgenticSkillsService,
  NullAgenticSkillsService,
  InstantiationType.Delayed,
);
registerSingleton(
  ICustomizationMigrationService,
  CustomizationMigrationService,
  InstantiationType.Delayed,
);
registerSingleton(
  ICustomizationMigrationTelemetryService,
  CustomizationMigrationTelemetryService,
  InstantiationType.Delayed,
);
registerSingleton(
  ICustomizationsTelemetryService,
  CustomizationsTelemetryService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatContextPickService,
  ChatContextPickService,
  InstantiationType.Delayed,
);
registerSingleton(IChatModeService, ChatModeService, InstantiationType.Delayed);
registerSingleton(
  IChatAttachmentResolveService,
  ChatAttachmentResolveService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatTodoListService,
  ChatTodoListService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatArtifactsService,
  ChatArtifactsService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatOutputRendererService,
  ChatOutputRendererService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatLayoutService,
  ChatLayoutService,
  InstantiationType.Delayed,
);
registerSingleton(
  IPlanReviewFeedbackService,
  PlanReviewFeedbackService,
  InstantiationType.Delayed,
);
registerSingleton(IChatTipService, ChatTipService, InstantiationType.Delayed);
registerSingleton(
  IChatDebugService,
  ChatDebugServiceImpl,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatImageCarouselService,
  ChatImageCarouselService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentHostImportConversationStore,
  AgentHostImportConversationStore,
  InstantiationType.Delayed,
);
registerSingleton(
  ISessionSummaryHoverService,
  SessionSummaryHoverService,
  InstantiationType.Delayed,
);
registerSingleton(
  IChatMicrosoftSignInProbeService,
  ChatMicrosoftSignInProbeService,
  InstantiationType.Delayed,
);
registerSingleton(
  IAgentSessionsService,
  AgentSessionsService,
  InstantiationType.Delayed,
);
