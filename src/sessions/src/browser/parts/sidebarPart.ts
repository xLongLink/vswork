/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@vswork/workbench/browser/parts/sidebar/media/sidebarpart.css';
import './media/sidebarPart.css';
import { isFullscreen, onDidChangeFullscreen } from '@vswork/core/browser/browser.js';
import { $, append, getWindowId, prepend } from '@vswork/core/browser/dom.js';
import { ActionsOrientation } from '@vswork/core/browser/ui/actionbar/actionbar.js';
import { AnchorAlignment } from '@vswork/core/browser/ui/contextview/contextview.js';
import { LayoutPriority } from '@vswork/core/browser/ui/grid/grid.js';
import { HoverPosition } from '@vswork/core/browser/ui/hover/hoverWidget.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Separator } from '@vswork/core/common/actions.js';
import { asPromise } from '@vswork/core/common/async.js';
import { isMacintosh, isNative, isWeb } from '@vswork/core/common/platform.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { HiddenItemStrategy, MenuWorkbenchToolBar } from '@vswork/platform/actions/browser/toolbar.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { getTitleBarStyle, hasNativeTitlebar } from '@vswork/platform/window/common/window.js';
import { Extensions } from '@vswork/workbench/browser/panecomposite.js';
import { Part } from '@vswork/workbench/browser/part.js';
import { ICompositeTitleLabel } from '@vswork/workbench/browser/parts/compositePart.js';
import { IPaneCompositeBarOptions } from '@vswork/workbench/browser/parts/paneCompositeBar.js';
import { AbstractPaneCompositePart, CompositeBarPosition } from '@vswork/workbench/browser/parts/paneCompositePart.js';
import { ActiveViewletContext, SidebarFocusContext } from '@vswork/workbench/common/contextkeys.js';
import {
    ACTIVITY_BAR_BADGE_BACKGROUND,
    ACTIVITY_BAR_BADGE_FOREGROUND,
    ACTIVITY_BAR_TOP_ACTIVE_BORDER,
    ACTIVITY_BAR_TOP_DRAG_AND_DROP_BORDER,
    ACTIVITY_BAR_TOP_FOREGROUND,
    ACTIVITY_BAR_TOP_INACTIVE_FOREGROUND,
    SIDE_BAR_DRAG_AND_DROP_BACKGROUND,
    SIDE_BAR_FOREGROUND,
    SIDE_BAR_TITLE_BORDER,
    SIDE_BAR_TITLE_FOREGROUND
} from '@vswork/workbench/common/theme.js';
import { IViewDescriptorService, ViewContainerLocation } from '@vswork/workbench/common/views.js';
import { agentsPanelForeground } from '@vswork/workbench/contrib/sessions/common/theme.js';
import { IExtensionService } from '@vswork/workbench/services/extensions/common/extensions.js';
import {
    IWorkbenchLayoutService,
    Parts,
    Position as SideBarPosition
} from '@vswork/workbench/services/layout/browser/layoutService.js';

import { AgentsWindowMenus } from '../agentsWindowMenus.js';

/** Sessions list minimum width; shared with the docked details panel so both snap closed alike. */
export const SESSIONS_LIST_MINIMUM_WIDTH = isWeb ? 270 : 170;

/**
 * Sidebar part specifically for agent sessions workbench.
 * This is a simplified version of the SidebarPart for agent session contexts.
 */
export class SidebarPart extends AbstractPaneCompositePart {
    static readonly activeViewletSettingsKey = 'workbench.agentsession.sidebar.activeviewletid';
    static readonly pinnedViewContainersKey = 'workbench.agentsession.pinnedViewlets2';
    static readonly placeholderViewContainersKey = 'workbench.agentsession.placeholderViewlets';
    static readonly viewContainersWorkspaceStateKey = 'workbench.agentsession.viewletsWorkspaceState';

    /** Visual margin values - sidebar is flush (no card appearance) */
    static readonly MARGIN_TOP = 0;
    static readonly MARGIN_BOTTOM = 0;
    static readonly MARGIN_LEFT = 0;
    private static readonly FOOTER_ITEM_HEIGHT = 26;
    private static readonly FOOTER_ITEM_GAP = 4;
    private static readonly FOOTER_VERTICAL_PADDING = 6;
    private static readonly FOOTER_BOTTOM_MARGIN = 2;
    private static readonly FOOTER_BORDER_TOP = 1;

    private footerContainer: HTMLElement | undefined;
    private sideBarTitleArea: HTMLElement | undefined;
    private footerToolbar: MenuWorkbenchToolBar | undefined;
    private previousLayoutDimensions: { width: number; height: number; top: number; left: number } | undefined;

    //#region IView

    readonly minimumWidth: number = SESSIONS_LIST_MINIMUM_WIDTH;
    readonly maximumWidth: number = Number.POSITIVE_INFINITY;
    readonly minimumHeight: number = 0;
    readonly maximumHeight: number = Number.POSITIVE_INFINITY;
    override get snap(): boolean {
        return true;
    }

    readonly priority: LayoutPriority = LayoutPriority.Low;

    get preferredWidth(): number | undefined {
        const viewlet = this.getActivePaneComposite();

        if (!viewlet) {
            return undefined;
        }

        const width = viewlet.getOptimalWidth();
        if (typeof width !== 'number') {
            return undefined;
        }

        return Math.max(width, 300);
    }

    //#endregion

    constructor(
        @INotificationService notificationService: INotificationService,
        @IStorageService storageService: IStorageService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IHoverService hoverService: IHoverService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IThemeService themeService: IThemeService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IExtensionService extensionService: IExtensionService,
        @IMenuService menuService: IMenuService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super(
            Parts.SIDEBAR_PART,
            { hasTitle: false, trailingSeparator: false, borderWidth: () => 0 },
            SidebarPart.activeViewletSettingsKey,
            ActiveViewletContext.bindTo(contextKeyService),
            SidebarFocusContext.bindTo(contextKeyService),
            'sideBar',
            'viewlet',
            SIDE_BAR_TITLE_FOREGROUND,
            SIDE_BAR_TITLE_BORDER,
            ViewContainerLocation.Sidebar,
            Extensions.Viewlets,
            AgentsWindowMenus.SidebarTitle,
            notificationService,
            storageService,
            contextMenuService,
            layoutService,
            keybindingService,
            hoverService,
            instantiationService,
            themeService,
            viewDescriptorService,
            contextKeyService,
            extensionService,
            menuService,
            configurationService
        );
    }

    override create(parent: HTMLElement): void {
        super.create(parent);
        this.createFooter(parent);
    }

    protected override createTitleArea(parent: HTMLElement): HTMLElement | undefined {
        const titleArea = super.createTitleArea(parent);
        this.sideBarTitleArea = titleArea;

        if (titleArea) {
            // Add a drag region so the sidebar title area can be used to move the window,
            // matching the titlebar's drag behavior.
            prepend(titleArea, $('div.titlebar-drag-region'));
        }

        // macOS native: the sidebar spans full height and the traffic lights
        // overlay the top-left corner. Add a fixed-width spacer inside the
        // title area to push content horizontally past the traffic lights.
        if (
            titleArea &&
            isMacintosh &&
            isNative &&
            !hasNativeTitlebar(this.configurationService, getTitleBarStyle(this.configurationService))
        ) {
            const spacer = $('div.window-controls-container');
            spacer.style.width = '70px';
            spacer.style.height = '100%';
            spacer.style.flexShrink = '0';
            spacer.style.order = '-1'; // match global-actions-left order so DOM order is respected
            prepend(titleArea, spacer);

            // Hide spacer in fullscreen (traffic lights are not shown)
            const updateSpacerVisibility = () => {
                spacer.style.display = isFullscreen(mainWindow) ? 'none' : '';
            };
            updateSpacerVisibility();
            this._register(
                onDidChangeFullscreen((windowId) => {
                    if (windowId === getWindowId(mainWindow)) {
                        updateSpacerVisibility();
                    }
                })
            );
        }

        return titleArea;
    }

    private createFooter(parent: HTMLElement): void {
        const footer = append(parent, $('.sidebar-footer.sidebar-action-list'));
        this.footerContainer = footer;

        this.footerToolbar = this._register(
            this.instantiationService.createInstance(MenuWorkbenchToolBar, footer, AgentsWindowMenus.SidebarFooter, {
                hiddenItemStrategy: HiddenItemStrategy.NoHide,
                toolbarOptions: { primaryGroup: () => true },
                telemetrySource: 'sidebarFooter'
            })
        );

        this._register(
            this.footerToolbar.onDidChangeMenuItems(() => {
                if (this.previousLayoutDimensions) {
                    const { width, height, top, left } = this.previousLayoutDimensions;
                    this.layout(width, height, top, left);
                }
            })
        );
    }

    private getFooterHeight(): number {
        const actionCount = this.footerToolbar?.getItemsLength() ?? 0;
        if (actionCount === 0) {
            return 0;
        }

        return (
            SidebarPart.FOOTER_VERTICAL_PADDING * 2 +
            actionCount * SidebarPart.FOOTER_ITEM_HEIGHT +
            (actionCount - 1) * SidebarPart.FOOTER_ITEM_GAP +
            SidebarPart.FOOTER_BOTTOM_MARGIN +
            SidebarPart.FOOTER_BORDER_TOP
        );
    }

    private updateFooterVisibility(): void {
        const footer = this.footerContainer;
        if (!footer) {
            return;
        }

        footer.style.display = this.getFooterHeight() > 0 ? '' : 'none';
    }

    override updateStyles(): void {
        super.updateStyles();

        const container = assertReturnsDefined(this.getContainer());

        container.style.backgroundColor = 'transparent';
        container.style.color = this.getColor(SIDE_BAR_FOREGROUND) || '';
        container.style.outlineColor = this.getColor(SIDE_BAR_DRAG_AND_DROP_BACKGROUND) ?? '';

        // No right border in sessions sidebar
        container.style.borderRightWidth = '';
        container.style.borderRightStyle = '';
        container.style.borderRightColor = '';

        if (this.sideBarTitleArea) {
            this.sideBarTitleArea.style.backgroundColor = 'transparent';
            this.sideBarTitleArea.style.color = this.getColor(agentsPanelForeground) || '';
        }
    }

    override layout(width: number, height: number, top: number, left: number): void {
        this.previousLayoutDimensions = { width, height, top, left };

        if (!this.layoutService.isVisible(Parts.SIDEBAR_PART)) {
            return;
        }

        this.updateFooterVisibility();
        const footerHeight = Math.min(height, this.getFooterHeight());

        // Layout content with reduced height to account for footer
        super.layout(width, height - footerHeight, top, left);

        // Restore the full grid-allocated dimensions so that Part.relayout() works correctly.
        Part.prototype.layout.call(this, width, height, top, left);
    }

    protected override getTitleAreaDropDownAnchorAlignment(): AnchorAlignment {
        return this.layoutService.getSideBarPosition() === SideBarPosition.LEFT
            ? AnchorAlignment.LEFT
            : AnchorAlignment.RIGHT;
    }

    protected override createTitleLabel(_parent: HTMLElement): ICompositeTitleLabel {
        // No title label in agent sessions sidebar
        return { updateTitle: () => {}, updateStyles: () => {} };
    }

    protected getCompositeBarOptions(): IPaneCompositeBarOptions {
        return {
            partContainerClass: 'sidebar',
            pinnedViewContainersKey: SidebarPart.pinnedViewContainersKey,
            placeholderViewContainersKey: SidebarPart.placeholderViewContainersKey,
            viewContainersWorkspaceStateKey: SidebarPart.viewContainersWorkspaceStateKey,
            icon: false,
            orientation: ActionsOrientation.HORIZONTAL,
            recomputeSizes: true,
            activityHoverOptions: {
                position: () =>
                    this.getCompositeBarPosition() === CompositeBarPosition.BOTTOM
                        ? HoverPosition.ABOVE
                        : HoverPosition.BELOW
            },
            fillExtraContextMenuActions: (actions) => {
                if (this.getCompositeBarPosition() === CompositeBarPosition.TITLE) {
                    const viewsSubmenuAction = this.getViewsSubmenuAction();
                    if (viewsSubmenuAction) {
                        actions.push(new Separator());
                        actions.push(viewsSubmenuAction);
                    }
                }
            },
            compositeSize: 0,
            iconSize: 16,
            overflowActionSize: 30,
            colors: (theme) => ({
                activeBackgroundColor: undefined,
                inactiveBackgroundColor: undefined,
                activeBorderBottomColor: theme.getColor(ACTIVITY_BAR_TOP_ACTIVE_BORDER),
                activeForegroundColor: theme.getColor(ACTIVITY_BAR_TOP_FOREGROUND),
                inactiveForegroundColor: theme.getColor(ACTIVITY_BAR_TOP_INACTIVE_FOREGROUND),
                badgeBackground: theme.getColor(ACTIVITY_BAR_BADGE_BACKGROUND),
                badgeForeground: theme.getColor(ACTIVITY_BAR_BADGE_FOREGROUND),
                dragAndDropBorder: theme.getColor(ACTIVITY_BAR_TOP_DRAG_AND_DROP_BORDER)
            }),
            compact: true
        };
    }

    protected shouldShowCompositeBar(): boolean {
        return false;
    }

    protected getCompositeBarPosition(): CompositeBarPosition {
        return CompositeBarPosition.TITLE;
    }

    focusActivityBar(): Promise<void> {
        return asPromise(() => {
            if (this.shouldShowCompositeBar()) {
                this.focusCompositeBar();
            }
        });
    }

    toJSON(): object {
        return { type: Parts.SIDEBAR_PART };
    }
}
