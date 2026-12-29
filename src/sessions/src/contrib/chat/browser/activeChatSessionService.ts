/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { derived, IReader } from '@vswork/core/common/observable.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    IActiveChatSessionService,
    IChatSessionContext
} from '@vswork/workbench/contrib/chat/common/activeChatSessionService.js';
import { getChatSessionType } from '@vswork/workbench/contrib/chat/common/model/chatUri.js';
import { INewSessionComposerService } from '@vswork/workbench/contrib/sessions/browser/newSessionComposerService.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { getHarnessPresentationOrDefault } from '@vswork/workbench/contrib/sessions/common/sessionsProvider.js';
import {
    IFocusedSessionHostService,
    ISessionHostService
} from '@vswork/workbench/services/sessions/browser/sessionHost.js';
import { getChatHarness } from '@vswork/workbench/services/sessions/common/session.js';

export class SessionsActiveChatSessionService implements IActiveChatSessionService {
    declare readonly _serviceBrand: undefined;

    readonly activeContext = derived<IChatSessionContext | undefined>(this, (reader) => {
        const host = this.focusedSessionHostService.focusedHost.read(reader);
        const session = host.session.read(reader);
        if (session) {
            return this.getContext(host.chat.read(reader)?.resource ?? session.resource, reader);
        }
        const composer = this.newSessionComposerService.getComposer(host, reader);
        if (!composer) {
            return undefined;
        }
        const labels = composer.targetLabels?.read(reader);
        return {
            sessionResource: undefined,
            projectRoot: labels?.projectRoot,
            repositoryRoot: labels?.repositoryRoot,
            labels: { harness: labels?.harness, workspace: labels?.workspace, environment: labels?.environment }
        };
    });

    constructor(
        @IFocusedSessionHostService
        private readonly focusedSessionHostService: IFocusedSessionHostService,
        @INewSessionComposerService
        private readonly newSessionComposerService: INewSessionComposerService,
        @ISessionsManagementService
        private readonly sessionsManagementService: ISessionsManagementService,
        @ISessionsProvidersService
        private readonly sessionsProvidersService: ISessionsProvidersService,
        @ISessionHostService
        private readonly sessionHostService: ISessionHostService
    ) {}

    getContext(resource: URI, reader?: IReader): IChatSessionContext | undefined {
        const focusedHost = this.focusedSessionHostService.focusedHost.read(reader);
        let ownedChat = this.sessionsManagementService.getSessionForChatResource(resource);
        if (!ownedChat) {
            // Bound drafts need not be published in the session indexes yet.
            for (const host of [focusedHost, ...this.sessionHostService.hosts.read(reader)]) {
                const session = host.session.read(reader);
                if (!session) {
                    continue;
                }
                const mainChat = session.mainChat.read(reader);
                const chat = host.chat.read(reader) ?? mainChat;
                if (isEqual(resource, mainChat.resource) || isEqual(resource, session.resource)) {
                    ownedChat = { session, chat: mainChat };
                    break;
                }
                if (isEqual(resource, chat.resource)) {
                    ownedChat = { session, chat };
                    break;
                }
            }
        }
        const session = ownedChat?.session ?? this.sessionsManagementService.getSession(resource);
        if (!session) {
            return undefined;
        }
        const chat = ownedChat?.chat ?? session.mainChat.read(reader);
        const workspace = chat.workspace.read(reader);
        const folder = workspace?.folders[0];
        const provider = this.sessionsProvidersService.getProvider(session.providerId, session.sessionId);
        return {
            sessionResource: resource,
            sessionType: getChatSessionType(resource),
            projectRoot: folder?.workingDirectory,
            repositoryRoot: folder?.root,
            labels: {
                harness: getHarnessPresentationOrDefault(provider, getChatHarness(session, chat), reader).label,
                workspace: workspace?.isVirtualWorkspace ? workspace.label : folder?.name,
                environment: provider?.environment.label ?? session.environment
            }
        };
    }
}
