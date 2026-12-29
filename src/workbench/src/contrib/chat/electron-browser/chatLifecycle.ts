/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isMacintosh } from '@vswork/core/common/platform.js';
import { localize } from '@vswork/core/nls.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';

import { ShutdownReason } from '../../../services/lifecycle/common/lifecycle.js';
import { AgentSessionProviders } from '../browser/agentSessions/agentSessions.js';
import { type IAgentSession, isSessionInProgressStatus } from '../browser/agentSessions/agentSessionsModel.js';

type ShutdownWarningSession = Pick<IAgentSession, 'isArchived' | 'providerType' | 'status'>;

export function getEffectiveSessionShutdownReason(
    reason: ShutdownReason,
    windowCount: number,
    macintosh: boolean
): ShutdownReason {
    return reason === ShutdownReason.CLOSE && !macintosh && windowCount === 1 ? ShutdownReason.QUIT : reason;
}

export async function confirmSessionShutdown(dialogService: IDialogService, reason: ShutdownReason): Promise<boolean> {
    let message: string;
    let detail: string;
    switch (reason) {
        case ShutdownReason.CLOSE:
            message = localize(
                'closeTheWindow.message',
                'A session is in progress. Are you sure you want to close the window?'
            );
            detail = localize('closeTheWindow.detail', 'The session will stop if you close the window.');
            break;
        case ShutdownReason.LOAD:
            message = localize(
                'changeWorkspace.message',
                'A session is in progress. Are you sure you want to change the workspace?'
            );
            detail = localize('changeWorkspace.detail', 'The session will stop if you change the workspace.');
            break;
        case ShutdownReason.RELOAD:
            message = localize(
                'reloadTheWindow.message',
                'A session is in progress. Are you sure you want to reload the window?'
            );
            detail = localize('reloadTheWindow.detail', 'The session will stop if you reload the window.');
            break;
        default:
            message = isMacintosh
                ? localize('quit.message', 'A session is in progress. Are you sure you want to quit?')
                : localize('exit.message', 'A session is in progress. Are you sure you want to exit?');
            detail = isMacintosh
                ? localize('quit.detail', 'The session will stop if you quit.')
                : localize('exit.detail', 'The session will stop if you exit.');
            break;
    }

    return (await dialogService.confirm({ message, detail, custom: true })).confirmed;
}

export function shouldWarnForSessionShutdown(session: ShutdownWarningSession): boolean {
    return (
        isSessionInProgressStatus(session.status) &&
        session.providerType !== AgentSessionProviders.Cloud &&
        !session.isArchived()
    );
}

/** Archived sessions also block unattended restarts. */
export function getChatUnattendedRestartBlocker(
    requestInProgress: boolean,
    pendingRequestSessionTypes: readonly string[],
    sessions: readonly Pick<IAgentSession, 'providerType' | 'status'>[]
): string | undefined {
    if (requestInProgress || pendingRequestSessionTypes.length > 0) {
        return 'chat.requestInProgress';
    }

    if (
        sessions.some(
            (session) =>
                session.providerType !== AgentSessionProviders.Cloud && isSessionInProgressStatus(session.status)
        )
    ) {
        return 'chat.sessionInProgress';
    }

    return undefined;
}
