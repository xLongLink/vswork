/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { derived, IReader, observableFromEvent, observableSignalFromEvent } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IActiveChatSessionService, IChatSessionContext } from '../common/activeChatSessionService.js';
import { isAgentHostSessionResource } from '../common/chatSessionsService.js';
import { getChatSessionType } from '../common/model/chatUri.js';
import { IAgentHostCustomizationService } from './agentSessions/agentHost/agentHostCustomizationService.js';
import { IChatWidgetService } from './chat.js';

export class ActiveChatSessionService extends Disposable implements IActiveChatSessionService {
    declare readonly _serviceBrand: undefined;

    private readonly focusedSession;
    private readonly workspaceFolders;
    private readonly customizationsChanged;

    readonly activeContext = derived<IChatSessionContext | undefined>(this, (reader) => {
        this.focusedSession.read(reader);
        const widget = this.chatWidgetService.lastFocusedWidget;
        if (!widget) {
            return undefined;
        }
        const resource = widget.viewModel?.sessionResource;
        const pending = widget.input.pendingDelegationTarget;
        if (!resource || (pending && pending !== getChatSessionType(resource))) {
            return {
                sessionResource: undefined,
                sessionType: pending,
                projectRoot: this.workspaceFolders.read(reader)[0]?.uri
            };
        }
        return this.getContext(resource, reader);
    });

    constructor(
        @IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
        @IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
        @IAgentHostCustomizationService
        private readonly agentHostCustomizationService: IAgentHostCustomizationService
    ) {
        super();
        this.focusedSession = observableSignalFromEvent(
            this,
            Event.any(chatWidgetService.onDidChangeFocusedSession, chatWidgetService.onDidRemoveWidget)
        );
        this.workspaceFolders = observableFromEvent(
            this,
            workspaceContextService.onDidChangeWorkspaceFolders,
            () => workspaceContextService.getWorkspace().folders
        );
        this.customizationsChanged = observableSignalFromEvent(
            this,
            agentHostCustomizationService.onDidChangeCustomizations
        );
    }

    getContext(resource: URI, reader?: IReader): IChatSessionContext {
        let projectRoot: URI | undefined;
        if (isAgentHostSessionResource(resource)) {
            this.customizationsChanged.read(reader);
            projectRoot = this.agentHostCustomizationService.getClientWorkingDirectoryUris(resource)[0];
        } else {
            projectRoot = this.workspaceFolders.read(reader)[0]?.uri;
        }
        return { sessionResource: resource, sessionType: getChatSessionType(resource), projectRoot };
    }
}

registerSingleton(IActiveChatSessionService, ActiveChatSessionService, InstantiationType.Delayed);
