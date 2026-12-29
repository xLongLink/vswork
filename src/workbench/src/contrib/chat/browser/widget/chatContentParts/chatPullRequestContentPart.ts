/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import './media/chatPullRequestContent.css';
import * as dom from '@vswork/core/browser/dom.js';
import { addDisposableListener } from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import { IChatPullRequestContent } from '../../../common/chatService/chatService.js';
import { IChatRendererContent, isResponseVM } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem } from '../../chat.js';
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';

export class ChatPullRequestContentPart extends Disposable implements IChatContentPart {
    public readonly domNode: HTMLElement;

    constructor(
        private readonly pullRequestContent: IChatPullRequestContent,
        private readonly context: IChatContentPartRenderContext,
        @ICommandService private readonly commandService: ICommandService,
        @IOpenerService private readonly openerService: IOpenerService
    ) {
        super();

        this.domNode = dom.$('.chat-pull-request-content-part');
        const container = dom.append(this.domNode, dom.$('.container'));
        const contentContainer = dom.append(container, dom.$('.content-container'));

        const titleContainer = dom.append(contentContainer, dom.$('.title-container'));
        const icon = dom.append(titleContainer, dom.$('.icon'));
        icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.gitPullRequest));
        const titleLink: HTMLAnchorElement = dom.append(titleContainer, dom.$('a.title'));
        titleLink.textContent = `${this.pullRequestContent.title} - ${this.pullRequestContent.author}`;
        if (this.pullRequestContent.uri) {
            titleLink.href = this.pullRequestContent.uri?.toString();
        }
        this._register(
            addDisposableListener(titleLink, 'click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.onDidClickTitle();
            })
        );
    }

    private onDidClickTitle(): void {
        const element = this.context.element;
        const isStale = isResponseVM(element) && element.isStale;
        if (!isStale) {
            this.commandService
                .executeCommand(
                    this.pullRequestContent.command.id,
                    ...(this.pullRequestContent.command.arguments ?? [])
                )
                ?.catch(onUnexpectedError);
            return;
        }

        // Restored or imported history must not run arbitrary commands; only open a web link.
        const uri = this.pullRequestContent.uri;
        if (URI.isUri(uri) && (uri.scheme === Schemas.https || uri.scheme === Schemas.http)) {
            this.openerService.open(uri, { allowCommands: false })?.catch(onUnexpectedError);
        }
    }

    hasSameContent(
        other: IChatRendererContent,
        _followingContent: IChatRendererContent[],
        _element: ChatTreeItem
    ): boolean {
        return other.kind === 'pullRequest';
    }

    addDisposable(disposable: IDisposable): void {
        this._register(disposable);
    }
}
