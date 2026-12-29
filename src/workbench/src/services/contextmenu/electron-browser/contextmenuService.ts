/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getZoomFactor } from '@vswork/core/browser/browser.js';
import {
    getContextMenuAutoSelectItem,
    IContextMenuDelegate,
    IContextMenuEvent
} from '@vswork/core/browser/contextmenu.js';
import * as dom from '@vswork/core/browser/dom.js';
import { StandardMouseEvent } from '@vswork/core/browser/mouseEvent.js';
import { AnchorAlignment, AnchorAxisAlignment, isAnchor } from '@vswork/core/browser/ui/contextview/contextview.js';
import { MenuContentAction } from '@vswork/core/browser/ui/menu/menu.js';
import {
    getActionForAltMode,
    IAction,
    Separator,
    SubmenuAction,
    WorkbenchActionExecutedClassification,
    WorkbenchActionExecutedEvent
} from '@vswork/core/common/actions.js';
import { onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { createSingleCallFunction } from '@vswork/core/common/functional.js';
import { stripIcons } from '@vswork/core/common/iconLabels.js';
import { unmnemonicLabel } from '@vswork/core/common/labels.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { isMacintosh, isWindows } from '@vswork/core/common/platform.js';
import { IContextMenuItem } from '@vswork/core/parts/contextmenu/common/contextmenu.js';
import { popup } from '@vswork/core/parts/contextmenu/electron-browser/contextmenu.js';
import { getMenuActionGroupTitle, IMenuService } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import {
    ContextMenuMenuDelegate,
    ContextMenuService as HTMLContextMenuService
} from '@vswork/platform/contextview/browser/contextMenuService.js';
import {
    IContextMenuMenuDelegate,
    IContextMenuService,
    IContextViewService
} from '@vswork/platform/contextview/browser/contextView.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { FocusMode } from '@vswork/platform/native/common/native.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { hasNativeContextMenu, MenuSettings } from '@vswork/platform/window/common/window.js';

import { IHostService } from '../../host/browser/host.js';

export class ContextMenuService implements IContextMenuService {
    declare readonly _serviceBrand: undefined;

    private impl: HTMLContextMenuService | NativeContextMenuService;
    private listener?: IDisposable;

    get onDidShowContextMenu(): Event<void> {
        return this.impl.onDidShowContextMenu;
    }
    get onDidHideContextMenu(): Event<void> {
        return this.impl.onDidHideContextMenu;
    }

    constructor(
        @INotificationService notificationService: INotificationService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IKeybindingService keybindingService: IKeybindingService,
        @IConfigurationService configurationService: IConfigurationService,
        @IContextViewService contextViewService: IContextViewService,
        @IMenuService menuService: IMenuService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IHostService hostService: IHostService
    ) {
        function createContextMenuService(native: boolean) {
            return native
                ? new NativeContextMenuService(
                      popup,
                      notificationService,
                      telemetryService,
                      keybindingService,
                      menuService,
                      contextKeyService,
                      hostService
                  )
                : new HTMLContextMenuService(
                      telemetryService,
                      notificationService,
                      contextViewService,
                      keybindingService,
                      menuService,
                      contextKeyService
                  );
        }

        // set initial context menu service
        let isNativeContextMenu = hasNativeContextMenu(configurationService);
        this.impl = createContextMenuService(isNativeContextMenu);

        // MacOS does not need a restart when the menu style changes
        // It should update the context menu style on menu style configuration change
        if (isMacintosh) {
            this.listener = configurationService.onDidChangeConfiguration((e) => {
                if (!e.affectsConfiguration(MenuSettings.MenuStyle)) {
                    return;
                }

                const newIsNativeContextMenu = hasNativeContextMenu(configurationService);
                if (newIsNativeContextMenu === isNativeContextMenu) {
                    return;
                }

                this.impl.dispose();
                this.impl = createContextMenuService(newIsNativeContextMenu);
                isNativeContextMenu = newIsNativeContextMenu;
            });
        }
    }

    dispose(): void {
        this.listener?.dispose();
        this.impl.dispose();
    }

    showContextMenu(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void {
        this.impl.showContextMenu(delegate);
    }
}

export class NativeContextMenuService extends Disposable implements IContextMenuService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidShowContextMenu = this._store.add(new Emitter<void>());
    readonly onDidShowContextMenu = this._onDidShowContextMenu.event;

    private readonly _onDidHideContextMenu = this._store.add(new Emitter<void>());
    readonly onDidHideContextMenu = this._onDidHideContextMenu.event;

    constructor(
        private readonly menuPopup: typeof popup,
        @INotificationService
        private readonly notificationService: INotificationService,
        @ITelemetryService private readonly telemetryService: ITelemetryService,
        @IKeybindingService private readonly keybindingService: IKeybindingService,
        @IMenuService private readonly menuService: IMenuService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IHostService private readonly hostService: IHostService
    ) {
        super();
    }

    showContextMenu(delegate: IContextMenuDelegate | IContextMenuMenuDelegate): void {
        delegate = ContextMenuMenuDelegate.transform(delegate, this.menuService, this.contextKeyService);

        const actions = delegate.getActions();
        if (actions.length) {
            const onHide = createSingleCallFunction(() => {
                delegate.onHide?.(false);

                dom.ModifierKeyEmitter.getInstance().resetKeyStatus();
                this._onDidHideContextMenu.fire();
            });

            const anchor = delegate.getAnchor();
            const targetWindow = dom.isHTMLElement(anchor)
                ? dom.getWindow(anchor)
                : anchor instanceof StandardMouseEvent
                  ? dom.getWindow(anchor.browserEvent)
                  : dom.getActiveWindow();
            const entryIndexes: number[] = [];
            const menu = this.createMenu(delegate, actions, onHide, targetWindow, undefined, entryIndexes);

            let x: number | undefined;
            let y: number | undefined;

            const zoom = getZoomFactor(targetWindow);
            if (dom.isHTMLElement(anchor)) {
                const clientRect = anchor.getBoundingClientRect();
                const elementPosition = {
                    left: clientRect.left,
                    top: clientRect.top,
                    width: clientRect.width,
                    height: clientRect.height
                };

                // Determine if element is clipped by viewport; if so we'll use the bottom-right of the visible portion
                const win = dom.getWindow(anchor);
                const vw = win.innerWidth;
                const vh = win.innerHeight;
                const isClipped =
                    clientRect.left < 0 || clientRect.top < 0 || clientRect.right > vw || clientRect.bottom > vh;

                if (isClipped) {
                    // Element is partially out of viewport: always place at bottom-right visible corner
                    x = Math.min(Math.max(clientRect.right, 0), vw);
                    y = Math.min(Math.max(clientRect.bottom, 0), vh);
                } else {
                    // Position according to the axis alignment and the anchor alignment:
                    // `HORIZONTAL` aligns at the top left or right of the anchor and
                    //  `VERTICAL` aligns at the bottom left of the anchor.
                    if (delegate.anchorAxisAlignment === AnchorAxisAlignment.HORIZONTAL) {
                        if (delegate.anchorAlignment === AnchorAlignment.LEFT) {
                            x = elementPosition.left;
                            y = elementPosition.top;
                        } else {
                            x = elementPosition.left + elementPosition.width;
                            y = elementPosition.top;
                        }

                        if (!isMacintosh) {
                            const window = dom.getWindow(anchor);
                            const availableHeightForMenu = window.screen.height - y;
                            if (
                                availableHeightForMenu <
                                actions.length * (isWindows ? 45 : 32) /* guess of 1 menu item height */
                            ) {
                                // this is a guess to detect whether the context menu would
                                // open to the bottom from this point or to the top. If the
                                // menu opens to the top, make sure to align it to the bottom
                                // of the anchor and not to the top.
                                // this seems to be only necessary for Windows and Linux.
                                y += elementPosition.height;
                            }
                        }
                    } else {
                        if (delegate.anchorAlignment === AnchorAlignment.LEFT) {
                            x = elementPosition.left;
                            y = elementPosition.top + elementPosition.height;
                        } else {
                            x = elementPosition.left + elementPosition.width;
                            y = elementPosition.top + elementPosition.height;
                        }
                    }
                }

                // Shift macOS menus by a few pixels below elements
                // to account for extra padding on top of native menu
                // https://github.com/microsoft/vscode/issues/84231
                if (isMacintosh) {
                    y += 4 / zoom;
                }
            } else if (isAnchor(anchor)) {
                x = anchor.x;
                y = anchor.y;
            } else {
                // We leave x/y undefined in this case which will result in
                // Electron taking care of opening the menu at the cursor position.
            }

            if (typeof x === 'number') {
                x = Math.floor(x * zoom);
            }

            if (typeof y === 'number') {
                y = Math.floor(y * zoom);
            }

            const selection = getContextMenuAutoSelectItem(delegate, actions);
            const positioningItem = typeof selection === 'number' ? entryIndexes[selection] : selection ? 0 : undefined;
            this.menuPopup(menu, { x, y, positioningItem }, () => onHide());

            this._onDidShowContextMenu.fire();
        }
    }

    private createMenu(
        delegate: IContextMenuDelegate,
        entries: readonly IAction[],
        onHide: () => void,
        targetWindow: Window,
        submenuIds = new Set<string>(),
        entryIndexes?: number[]
    ): IContextMenuItem[] {
        const items: IContextMenuItem[] = [];
        // Native menus have no group headers on all platforms, so a group's title becomes a disabled item
        // at the start of the group. It is the label of the separator before the group, or else the group
        // title of its first action.
        let separatorLabel: string | undefined;
        let isGroupStart = true;
        for (const entry of entries) {
            if (entry instanceof Separator) {
                isGroupStart = true;
                separatorLabel = entry.label || undefined;
                if (entry.label && items.length === 0) {
                    // A header at the start needs no separator
                    entryIndexes?.push(0);
                    continue;
                }
            } else if (isGroupStart) {
                isGroupStart = false;
                const title = separatorLabel || getMenuActionGroupTitle(entry);
                if (title) {
                    items.push({ label: unmnemonicLabel(stripIcons(title)).trim(), enabled: false });
                }
            }

            entryIndexes?.push(items.length);
            const item = this.createMenuItem(delegate, entry, onHide, targetWindow, submenuIds);
            if (item) {
                items.push(item);
            }
        }
        return items;
    }

    private createMenuItem(
        delegate: IContextMenuDelegate,
        entry: IAction,
        onHide: () => void,
        targetWindow: Window,
        submenuIds: Set<string>
    ): IContextMenuItem | undefined {
        // Separator
        if (entry instanceof Separator) {
            return { type: 'separator' };
        }

        // Submenu
        if (entry instanceof SubmenuAction) {
            if (submenuIds.has(entry.id)) {
                console.warn(`Found submenu cycle: ${entry.id}`);
                return undefined;
            }

            return {
                label: unmnemonicLabel(stripIcons(entry.label)).trim(),
                submenu: this.createMenu(
                    delegate,
                    entry.actions,
                    onHide,
                    targetWindow,
                    new Set([...submenuIds, entry.id])
                )
            };
        }

        // Normal Menu Item
        else {
            entry = getActionForAltMode(entry, dom.ModifierKeyEmitter.getInstance().keyStatus);
            let type: 'radio' | 'checkbox' | undefined = undefined;
            if (entry.checked) {
                if (typeof delegate.getCheckedActionsRepresentation === 'function') {
                    type = delegate.getCheckedActionsRepresentation(entry);
                } else {
                    type = 'checkbox';
                }
            }

            const item: IContextMenuItem = {
                label: unmnemonicLabel(
                    stripIcons(entry instanceof MenuContentAction ? (entry.nativeLabel ?? entry.label) : entry.label)
                ).trim(),
                checked: !!entry.checked,
                type,
                enabled: !!entry.enabled,
                click: (event) => {
                    // To preserve pre-electron-2.x behaviour, we first trigger
                    // the onHide callback and then the action.
                    // Fixes https://github.com/microsoft/vscode/issues/45601
                    onHide();

                    // Run action which will close the menu
                    this.runAction(entry, delegate, event, targetWindow)?.catch(onUnexpectedError);
                }
            };

            const keybinding = delegate.getKeyBinding
                ? delegate.getKeyBinding(entry)
                : this.keybindingService.lookupKeybinding(entry.id);
            if (keybinding) {
                const electronAccelerator = keybinding.getElectronMenuAccelerator();
                if (electronAccelerator) {
                    item.accelerator = electronAccelerator;
                } else {
                    const label = keybinding.getLabel();
                    if (label) {
                        item.label = `${item.label} [${label}]`;
                    }
                }
            }

            return item;
        }
    }

    private async runAction(
        actionToRun: IAction,
        delegate: IContextMenuDelegate,
        event: IContextMenuEvent,
        targetWindow: Window
    ): Promise<void> {
        if (!delegate.skipTelemetry) {
            this.telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>(
                'workbenchActionExecuted',
                { id: actionToRun.id, from: 'contextMenu' }
            );
        }

        const context = delegate.getActionsContext ? delegate.getActionsContext(event) : undefined;

        try {
            // Native menus can run actions in an inactive application; DOM focus alone cannot activate it.
            await this.hostService.focus(targetWindow, { mode: FocusMode.Force });

            if (delegate.actionRunner) {
                await delegate.actionRunner.run(actionToRun, context);
            } else if (actionToRun.enabled) {
                await actionToRun.run(context);
            }
        } catch (error) {
            this.notificationService.error(toError(error));
        }
    }
}

registerSingleton(IContextMenuService, ContextMenuService, InstantiationType.Delayed);
