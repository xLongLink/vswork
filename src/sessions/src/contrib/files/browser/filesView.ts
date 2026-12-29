/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/filesView.css';
import * as dom from '@vswork/core/browser/dom.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IViewPaneLocationColors, IViewPaneOptions, ViewPane } from '@vswork/workbench/browser/parts/views/viewPane.js';
import { IViewDescriptorService } from '@vswork/workbench/common/views.js';
import { ExplorerView } from '@vswork/workbench/contrib/files/browser/views/explorerView.js';
import { ExplorerDelegate } from '@vswork/workbench/contrib/files/browser/views/explorerViewer.js';
import { NEW_FILE_TAB_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { agentsPanelBackground } from '@vswork/workbench/contrib/sessions/common/theme.js';

const $ = dom.$;

export const SESSIONS_FILES_EMPTY_VIEW_ID = 'sessions.files.explorer.empty';

export class SessionsExplorerView extends ExplorerView {
    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);
        this.setSizeToContent(this.isSizeToContent);
        this._register(this.tree.onDidChangeContentHeight(() => this._onDidChangeOptimalHeight.fire()));
        this._register(
            this.tree.onDidScroll((event) => {
                if (event.scrollHeightChanged) {
                    this._onDidChangeOptimalHeight.fire();
                }
            })
        );
    }

    override setSizeToContent(enabled: boolean): void {
        super.setSizeToContent(enabled);
        this.tree?.updateOptions({ paddingBottom: enabled ? 0 : ExplorerDelegate.ITEM_HEIGHT });
    }

    protected override getOptimalBodyHeight(): number | undefined {
        return this.tree?.scrollHeight;
    }

    override async selectResource(resource: URI | undefined, reveal = this.autoReveal, retry = 0): Promise<void> {
        if (resource && reveal === 'force' && retry === 0) {
            await this.commandService.executeCommand(NEW_FILE_TAB_COMMAND_ID);
            if (!this.isBodyVisible()) {
                await Event.toPromise(Event.filter(this.onDidChangeBodyVisibility, () => this.isBodyVisible()));
            }
        }
        await super.selectResource(resource, reveal, retry);
    }

    protected override get primaryActionGroups(): string[] | undefined {
        return ['1_files'];
    }

    protected override getLocationBasedColors(): IViewPaneLocationColors {
        const colors = super.getLocationBasedColors();
        return {
            ...colors,
            background: agentsPanelBackground,
            listOverrideStyles: { ...colors.listOverrideStyles, listBackground: agentsPanelBackground }
        };
    }
}

export class SessionsExplorerEmptyView extends ViewPane {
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
        @IHoverService hoverService: IHoverService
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

    protected override renderBody(container: HTMLElement): void {
        super.renderBody(container);

        const bodyContainer = dom.append(container, $('.files-empty-view-body'));
        const welcomeContainer = dom.append(bodyContainer, $('.files-empty-welcome'));

        const welcomeMessage = dom.append(welcomeContainer, $('.files-empty-welcome-message'));
        welcomeMessage.textContent = localize('filesView.noFiles', 'Folders and files will appear here.');
    }
}
