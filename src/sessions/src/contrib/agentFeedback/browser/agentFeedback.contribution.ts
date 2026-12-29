/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@vswork/core/nls.js';
import {
    EditorContributionInstantiation,
    registerEditorContribution
} from '@vswork/editor/browser/editorExtensions.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@vswork/workbench/common/contributions.js';
import { AGENTS_WINDOW_EDITOR_COMMENTS_SETTING } from '@vswork/workbench/contrib/comments/common/commentsConfiguration.js';
import { IAgentFeedbackService } from '@vswork/workbench/contrib/sessions/browser/agentFeedback.js';
import { AgentEditorCommentsProviderContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentEditorCommentsProvider.js';
import { AgentFeedbackAttachmentContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackAttachment.js';
import { AgentFeedbackAttachmentWidgetContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackAttachmentWidget.js';
import {
    ActiveSessionFeedbackContextContribution,
    registerAgentFeedbackEditorActions
} from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorActions.js';
import { AgentFeedbackEditorCommentButtonContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorCommentButton.js';
import {
    AgentFeedbackEditorInputContribution,
    registerAgentFeedbackEditorInputActions
} from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorInputContribution.js';
import { AgentFeedbackEditorOverlay } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorOverlay.js';
import { AGENTS_WINDOW_PR_COMMENTS_SETTING } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorUtils.js';
import { AgentFeedbackEditorWidgetContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackEditorWidgetContribution.js';
import { AgentFeedbackOverviewRulerContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackOverviewRulerContribution.js';
import { AgentFeedbackPRReviewSeederContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackPRReviewSeeder.js';
import { AgentFeedbackPRThreadResolverContribution } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackPRThreadResolver.js';
import { registerAgentFeedbackReviewCommands } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackReviewCommands.js';
import { AgentFeedbackService } from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackService.js';
import {
    AgentFeedbackWorkbenchCommentsContribution,
    registerAgentFeedbackWorkbenchCommentActions
} from '@vswork/workbench/contrib/sessions/browser/agentFeedback/agentFeedbackWorkbenchComments.js';

registerEditorContribution(
    AgentFeedbackEditorWidgetContribution.ID,
    AgentFeedbackEditorWidgetContribution,
    EditorContributionInstantiation.Eventually
);
// Registered here rather than next to the class, so that a test can load the class without adding it to every editor.
registerEditorContribution(
    AgentFeedbackEditorInputContribution.ID,
    AgentFeedbackEditorInputContribution,
    EditorContributionInstantiation.Eventually
);
registerEditorContribution(
    AgentFeedbackEditorCommentButtonContribution.ID,
    AgentFeedbackEditorCommentButtonContribution,
    EditorContributionInstantiation.Eventually
);
registerEditorContribution(
    AgentFeedbackOverviewRulerContribution.ID,
    AgentFeedbackOverviewRulerContribution,
    EditorContributionInstantiation.Eventually
);

registerWorkbenchContribution2(
    ActiveSessionFeedbackContextContribution.ID,
    ActiveSessionFeedbackContextContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(AgentFeedbackEditorOverlay.ID, AgentFeedbackEditorOverlay, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(
    AgentFeedbackAttachmentContribution.ID,
    AgentFeedbackAttachmentContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    AgentFeedbackPRThreadResolverContribution.ID,
    AgentFeedbackPRThreadResolverContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    AgentFeedbackPRReviewSeederContribution.ID,
    AgentFeedbackPRReviewSeederContribution,
    WorkbenchPhase.AfterRestored
);
registerWorkbenchContribution2(
    AgentEditorCommentsProviderContribution.ID,
    AgentEditorCommentsProviderContribution,
    WorkbenchPhase.BlockRestore
);
registerWorkbenchContribution2(
    AgentFeedbackWorkbenchCommentsContribution.ID,
    AgentFeedbackWorkbenchCommentsContribution,
    WorkbenchPhase.BlockRestore
);

registerAgentFeedbackEditorActions();
registerAgentFeedbackEditorInputActions();

registerAgentFeedbackWorkbenchCommentActions();

registerAgentFeedbackReviewCommands();

registerSingleton(IAgentFeedbackService, AgentFeedbackService, InstantiationType.Delayed);

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    id: 'chat',
    properties: {
        [AGENTS_WINDOW_PR_COMMENTS_SETTING]: {
            type: 'boolean',
            default: false,
            scope: ConfigurationScope.APPLICATION,
            tags: ['experimental'],
            experiment: { mode: 'auto' },
            description: localize(
                'chat.experimental.agentsWindowPRComments',
                'Enables the PR Comment option when adding feedback in the Agents Window.'
            )
        },
        [AGENTS_WINDOW_EDITOR_COMMENTS_SETTING]: {
            type: 'boolean',
            default: false,
            scope: ConfigurationScope.APPLICATION,
            tags: ['experimental'],
            experiment: { mode: 'auto' },
            description: localize(
                'chat.experimental.agentsWindowEditorComments',
                'Controls whether agent feedback in the Agents Window is shown with the same comment widget as the editor.'
            )
        }
    }
});

// Register the custom attachment widget for agentFeedback attachments
registerWorkbenchContribution2(
    AgentFeedbackAttachmentWidgetContribution.ID,
    AgentFeedbackAttachmentWidgetContribution,
    WorkbenchPhase.AfterRestored
);
