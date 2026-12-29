/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { autorun } from '@vswork/core/common/observable.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';

import { ISessionHost } from '../../../../services/sessions/browser/sessionHost.js';
import { IChatWidgetService } from '../../../chat/browser/chat.js';
import { IAgentFeedbackService } from '../agentFeedback.js';
import type { ISessionChatPillsDebugData } from '../chat/sessionChatInputToolbarDebug.js';
import { IGitHubService } from '../github/githubService.js';
import { ISessionAgentMergeService } from '../sessionAgentMerge.js';
import { SessionInputBannerModel } from './sessionInputBannerModel.js';
import { SessionInputBannerWidget } from './sessionInputBannerWidget.js';

/** Hosts actionable CI and review-feedback banners above the chat input of its window's session. */
export class SessionInputBanners extends Disposable {
    readonly domNode = dom.$('.session-input-banners.empty');
    private readonly model: SessionInputBannerModel;

    constructor(
        @ISessionHost sessionHost: ISessionHost,
        @IConfigurationService configurationService: IConfigurationService,
        @ISessionAgentMergeService
        sessionAgentMergeService: ISessionAgentMergeService,
        @IGitHubService gitHubService: IGitHubService,
        @IAgentFeedbackService feedbackService: IAgentFeedbackService,
        @ICommandService commandService: ICommandService,
        @IStorageService storageService: IStorageService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ILogService logService: ILogService,
        @IChatWidgetService chatWidgetService: IChatWidgetService
    ) {
        super();
        this.model = this._register(
            new SessionInputBannerModel(
                sessionHost,
                configurationService,
                sessionAgentMergeService,
                gitHubService,
                feedbackService,
                commandService,
                storageService,
                logService,
                chatWidgetService
            )
        );
        const widget = this._register(instantiationService.createInstance(SessionInputBannerWidget, []));
        this.domNode.appendChild(widget.domNode);
        this._register(
            autorun((reader) => {
                const banners = this.model.banners.read(reader);
                this.domNode.classList.toggle('empty', banners.length === 0);
                widget.setBanners(banners);
            })
        );
    }

    setActive(active: boolean): void {
        this.model.setActive(active);
    }

    setDebugData(data: ISessionChatPillsDebugData | undefined): void {
        this.model.setDebugData(data);
    }
}
