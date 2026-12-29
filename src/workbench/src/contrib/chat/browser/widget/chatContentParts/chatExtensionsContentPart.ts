/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import './media/chatExtensionsContent.css';
import * as dom from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { PagedModel } from '@vswork/core/common/paging.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { localize } from '@vswork/core/nls.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { ExtensionsList, getExtensions } from '../../../../extensions/browser/extensionsViewer.js';
import { IExtensionsWorkbenchService } from '../../../../extensions/common/extensions.js';
import { IChatExtensionsContent } from '../../../common/chatService/chatService.js';
import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
import { ChatTreeItem, ChatViewId, IChatCodeBlockInfo } from '../../chat.js';
import { IChatContentPart } from './chatContentParts.js';

export class ChatExtensionsContentPart extends Disposable implements IChatContentPart {
    public readonly domNode: HTMLElement;

    public get codeblocks(): IChatCodeBlockInfo[] {
        return [];
    }

    public get codeblocksPartId(): string | undefined {
        return undefined;
    }

    constructor(
        private readonly extensionsContent: IChatExtensionsContent,
        @IExtensionsWorkbenchService
        extensionsWorkbenchService: IExtensionsWorkbenchService,
        @IInstantiationService instantiationService: IInstantiationService
    ) {
        super();

        this.domNode = dom.$('.chat-extensions-content-part');
        const loadingElement = dom.append(this.domNode, dom.$('.loading-extensions-element'));
        dom.append(
            loadingElement,
            dom.$(ThemeIcon.asCSSSelector(ThemeIcon.modify(Codicon.loadingCompact, 'spin'))),
            dom.$('span.loading-message', undefined, localize('chat.extensions.loading', 'Loading extensions...'))
        );

        const extensionsList = dom.append(this.domNode, dom.$('.extensions-list'));
        const list = this._register(
            instantiationService.createInstance(
                ExtensionsList,
                extensionsList,
                ChatViewId,
                { alwaysConsumeMouseWheel: false },
                { onFocus: Event.None, onBlur: Event.None, filters: {} }
            )
        );
        getExtensions(extensionsContent.extensions, extensionsWorkbenchService)
            .then((extensions) => {
                loadingElement.remove();
                if (this._store.isDisposed) {
                    return;
                }
                list.setModel(new PagedModel(extensions));
                list.layout();
            })
            .catch(onUnexpectedError);
    }

    hasSameContent(
        other: IChatRendererContent,
        _followingContent: IChatRendererContent[],
        _element: ChatTreeItem
    ): boolean {
        return (
            other.kind === 'extensions' &&
            other.extensions.length === this.extensionsContent.extensions.length &&
            other.extensions.every((ext) => this.extensionsContent.extensions.includes(ext))
        );
    }

    addDisposable(disposable: IDisposable): void {
        this._register(disposable);
    }
}
