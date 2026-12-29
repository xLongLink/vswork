/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parseLeadingSlashCommand } from '@vswork/agents/common/agentHostSlashCommand.js';
import { resolveCopilotConfigSlashCommandOnSend } from '@vswork/agents/common/copilotConfigSlashCommands.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IWorkbenchContribution } from '@vswork/workbench/common/contributions.js';
import { applyAgentHostCompletionAction } from '@vswork/workbench/contrib/chat/browser/agentHostCompletionAction.js';
import {
    type IChatSubmitRequest,
    IChatSubmitRequestHandlerService
} from '@vswork/workbench/contrib/chat/browser/chatSubmitRequestHandlerService.js';
import { SessionType } from '@vswork/workbench/contrib/chat/common/chatSessionsService.js';
import { getChatSessionType } from '@vswork/workbench/contrib/chat/common/model/chatUri.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { isAgentHostProvider } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';

export class SessionsCopilotConfigSlashSubmitHandlerContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.contrib.chat.copilotConfigSlashSubmitHandler';

    constructor(
        @IChatSubmitRequestHandlerService
        submitRequestHandlerService: IChatSubmitRequestHandlerService,
        @ISessionsManagementService
        private readonly _sessionsManagementService: ISessionsManagementService,
        @ISessionsProvidersService
        private readonly _sessionsProvidersService: ISessionsProvidersService,
        @IDialogService private readonly _dialogService: IDialogService,
        @IStorageService private readonly _storageService: IStorageService
    ) {
        super();
        this._register(
            submitRequestHandlerService.register({
                id: 'sessions.copilot.configSlash',
                tryHandle: (request) => this._tryHandle(request)
            })
        );
    }

    private async _tryHandle(request: IChatSubmitRequest): Promise<boolean> {
        if (getChatSessionType(request.sessionResource) !== SessionType.AgentHostCopilot) {
            return false;
        }
        const slashCommand = parseLeadingSlashCommand(request.input);
        const configAction = slashCommand
            ? resolveCopilotConfigSlashCommandOnSend(slashCommand.command, slashCommand.rawRest)
            : undefined;
        if (!configAction) {
            return false;
        }
        const session = this._sessionsManagementService.getSession(request.sessionResource);
        const providerId = session?.providerId ?? request.providerId;
        const sessionId = session?.sessionId ?? request.sessionId;
        if (!providerId || !sessionId) {
            return false;
        }
        const provider = this._sessionsProvidersService.getProvider(providerId);
        if (!provider || !isAgentHostProvider(provider)) {
            return false;
        }
        // The submitting chat's settings change, not its session's other chats'.
        const chat = request.sessionResource;
        await applyAgentHostCompletionAction(
            { applyConfig: configAction.applyConfig },
            this._dialogService,
            this._storageService,
            async (config) => {
                await Promise.all(
                    Object.entries(config).map(([key, value]) =>
                        provider.setSessionConfigValue(sessionId, chat, key, value)
                    )
                );
            },
            provider.getSessionConfig(sessionId, chat)
        );
        return !configAction.strippedPrompt;
    }
}
