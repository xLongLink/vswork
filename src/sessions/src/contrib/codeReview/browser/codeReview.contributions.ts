/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    ActiveEditorContext,
    IsSessionsWindowContext,
    IsTopRightEditorGroupContext
} from '@vswork/workbench/common/contextkeys.js';
import { CHAT_CATEGORY } from '@vswork/workbench/contrib/chat/browser/actions/chatActions.js';
import { IChatWidgetService } from '@vswork/workbench/contrib/chat/browser/chat.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { SessionChangesEditorInput } from '@vswork/workbench/contrib/sessionChanges/browser/sessionChangesEditorInput.js';
import { ISessionChangesService } from '@vswork/workbench/contrib/sessionChanges/browser/sessionChangesService.js';
import { ICodeReviewService } from '@vswork/workbench/contrib/sessions/browser/codeReviewService.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { resolveSessionCommandTarget } from '@vswork/workbench/contrib/sessions/browser/sessionCommandTarget.js';
import {
    DesktopLayoutContext,
    SessionHasChangesContext,
    SessionIsCreatedContext,
    SessionWorkspaceIsVirtualContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { SessionStatus } from '@vswork/workbench/services/sessions/common/session.js';

import { CodeReviewService } from './codeReviewService.js';

registerSingleton(ICodeReviewService, CodeReviewService, InstantiationType.Delayed);

const CODE_REVIEW_QUERY = '/code-review';

const desktopDetailPanel = DesktopLayoutContext;

const desktopCodeReviewWhen = ContextKeyExpr.and(
    IsSessionsWindowContext,
    ActiveEditorContext.isEqualTo(SessionChangesEditorInput.EDITOR_ID),
    desktopDetailPanel,
    IsTopRightEditorGroupContext,
    SessionWorkspaceIsVirtualContext.toNegated(),
    SessionIsCreatedContext,
    SessionHasChangesContext
);

class RunSessionCodeReviewAction extends Action2 {
    static readonly ID = 'sessions.codeReview.run';

    constructor() {
        super({
            id: RunSessionCodeReviewAction.ID,
            title: localize2('sessions.runCodeReview', 'Run Code Review'),
            tooltip: localize('sessions.runCodeReview.tooltip', 'Run Code Review'),
            category: CHAT_CATEGORY,
            icon: Codicon.codeReview,
            precondition: ContextKeyExpr.or(ChatContextKeys.hasAgentSessionChanges, SessionHasChangesContext),
            menu: {
                // First in the header row of the Changes editor, before the More Actions menu of its diff actions.
                id: Menus.SessionsEditorHeaderSecondary,
                group: 'navigation',
                order: 10,
                when: desktopCodeReviewWhen
            }
        });
    }

    override async run(accessor: ServicesAccessor, sessionResource?: URI): Promise<void> {
        const sessionManagementService = accessor.get(ISessionsManagementService);
        const chatWidgetService = accessor.get(IChatWidgetService);
        const sessionChangesService = accessor.get(ISessionChangesService);

        const candidateResource = URI.isUri(sessionResource)
            ? sessionResource
            : resolveSessionCommandTarget(accessor, [])?.session?.resource;
        const resource = candidateResource
            ? (sessionChangesService.getSessionResource(candidateResource) ?? candidateResource)
            : undefined;
        if (!resource) {
            return;
        }

        const session = sessionManagementService.getSession(resource);
        if (!session) {
            return;
        }

        if (session.capabilities.get().supportsMultipleChats) {
            if (session.status.get() === SessionStatus.Untitled) {
                await sessionManagementService.sendNewChatRequest(session, { query: CODE_REVIEW_QUERY });
            } else {
                // sendNewChatRequest only starts pending sessions; an existing session gets a new chat instead.
                // forceNew keeps any unsent draft chat (and its composed input) untouched.
                const chat = await sessionManagementService.createNewChatInSession(session, { forceNew: true });
                if (chat) {
                    await sessionManagementService.sendRequest(session, chat, { query: CODE_REVIEW_QUERY });
                }
            }
        } else {
            chatWidgetService
                .getWidgetBySessionResource(session.resource)
                ?.acceptInput(CODE_REVIEW_QUERY)
                ?.catch(onUnexpectedError);
        }
    }
}

registerAction2(RunSessionCodeReviewAction);
