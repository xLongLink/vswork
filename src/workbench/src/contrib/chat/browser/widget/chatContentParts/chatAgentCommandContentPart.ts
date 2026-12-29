/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button } from '@vswork/core/browser/ui/button/button.js';
import { HoverStyle } from '@vswork/core/browser/ui/hover/hover.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { localize } from '@vswork/core/nls.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';

import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
import { IChatAgentCommand } from '../../../common/participants/chatAgents.js';
import { chatSubcommandLeader } from '../../../common/requestParser/chatParserTypes.js';
import { ChatTreeItem } from '../../chat.js';
import { IChatContentPart } from './chatContentParts.js';

export class ChatAgentCommandContentPart extends Disposable implements IChatContentPart {
    readonly domNode: HTMLElement = document.createElement('span');

    constructor(
        cmd: IChatAgentCommand,
        onClick: () => void,
        @IHoverService private readonly _hoverService: IHoverService
    ) {
        super();
        this.domNode.classList.add('chat-agent-command');
        this.domNode.setAttribute('aria-label', cmd.name);
        this.domNode.setAttribute('role', 'button');

        const groupId = generateUuid();

        const commandSpan = document.createElement('span');
        this.domNode.appendChild(commandSpan);
        commandSpan.innerText = chatSubcommandLeader + cmd.name;
        this._store.add(
            this._hoverService.setupDelayedHover(
                commandSpan,
                { content: cmd.description, style: HoverStyle.Pointer },
                { groupId }
            )
        );

        const rerun = localize('rerun', 'Rerun without {0}{1}', chatSubcommandLeader, cmd.name);
        const btn = new Button(this.domNode, { ariaLabel: rerun });
        btn.icon = Codicon.closeSmall;
        this._store.add(btn.onDidClick(() => onClick()));
        this._store.add(btn);
        this._store.add(
            this._hoverService.setupDelayedHover(
                btn.element,
                { content: rerun, style: HoverStyle.Pointer },
                { groupId }
            )
        );
    }

    hasSameContent(
        _other: IChatRendererContent,
        _followingContent: IChatRendererContent[],
        _element: ChatTreeItem
    ): boolean {
        return false;
    }
}
