/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../widget/media/chatViewWelcome.css';
import { $, append, clearNode } from '@vswork/core/browser/dom.js';
import { DomScrollableElement } from '@vswork/core/browser/ui/scrollbar/scrollableElement.js';
import { MarkdownString } from '@vswork/core/common/htmlContent.js';
import { MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { autorun } from '@vswork/core/common/observable.js';
import { ScrollbarVisibility } from '@vswork/core/common/scrollable.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { IViewPaneOptions, ViewPane } from '../../../../browser/parts/views/viewPane.js';
import { IViewDescriptorService } from '../../../../common/views.js';
import { IManagedSettingsUpdateService } from '../../../../services/policies/common/managedSettingsUpdate.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { ChatViewWelcomePart } from './chatViewWelcomeController.js';

/** A read-only replacement for Chat. Never creates a chat widget or session. */
export class ChatUpdateRequiredView extends ViewPane {
    private content: HTMLElement | undefined;
    private scrollable: DomScrollableElement | undefined;
    private readonly welcome = this._register(new MutableDisposable<ChatViewWelcomePart>());

    constructor(
        options: IViewPaneOptions,
        @IKeybindingService keybindingService: IKeybindingService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IOpenerService openerService: IOpenerService,
        @IThemeService themeService: IThemeService,
        @IHoverService hoverService: IHoverService,
        @IManagedSettingsUpdateService
        private readonly updateService: IManagedSettingsUpdateService
    ) {
        super(
            options,
            keybindingService,
            contextMenuService,
            configurationService,
            contextKeyService,
            viewDescriptorService,
            instantiationService,
            openerService,
            themeService,
            hoverService
        );
    }

    protected override renderBody(parent: HTMLElement): void {
        super.renderBody(parent);
        parent.classList.add('chat-view-welcome-visible');
        const container = append(parent, $('.chat-view-welcome.chat-update-required'));
        const content = (this.content = $('.chat-update-required-content', { tabIndex: 0, role: 'region' }));
        const scrollable = (this.scrollable = this._register(
            new DomScrollableElement(content, {
                horizontal: ScrollbarVisibility.Hidden,
                vertical: ScrollbarVisibility.Auto
            })
        ));
        container.appendChild(scrollable.getDomNode());
        this._register(
            autorun((reader) => {
                const hadFocus = content.contains(content.ownerDocument.activeElement);
                this.welcome.clear();
                clearNode(content);
                const info = this.updateService.updateInfo.read(reader);
                if (!info) {
                    content.removeAttribute('aria-label');
                    return;
                }
                content.setAttribute('aria-label', info.title);
                const welcome = (this.welcome.value = this.instantiationService.createInstance(
                    ChatViewWelcomePart,
                    {
                        title: info.title,
                        message: info.message,
                        additionalMessage: info.detail,
                        tips: info.updateStatus ? new MarkdownString(info.updateStatus) : undefined,
                        primaryAction: info.action
                    },
                    { location: ChatAgentLocation.Chat }
                ));
                content.appendChild(welcome.element);
                scrollable.scanDomNode();
                if (hadFocus) {
                    content.focus();
                }
            })
        );
    }

    protected override layoutBody(height: number, width: number): void {
        super.layoutBody(height, width);
        if (this.content && this.scrollable) {
            this.content.style.height = `${height}px`;
            this.scrollable.getDomNode().style.height = `${height}px`;
            this.scrollable.scanDomNode();
        }
    }

    override focus(): void {
        super.focus();
        this.content?.focus();
    }
}
