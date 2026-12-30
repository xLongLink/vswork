/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { handleAsync, onUnexpectedError } from '@vswork/core/common/errors.js';
import './media/actions.css';
import { getZoomLevel } from '@vswork/core/browser/browser.js';
import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { getIconClasses } from '@vswork/editor/common/services/getIconClasses.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { Categories } from '@vswork/platform/action/common/actionCommonCategories.js';
import { Action2, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ICommandHandler } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { FileKind } from '@vswork/platform/files/common/files.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { FocusMode, INativeHostService } from '@vswork/platform/native/common/native.js';
import {
    IQuickInputButton,
    IQuickInputService,
    IQuickPickItem,
    QuickPickInput
} from '@vswork/platform/quickinput/common/quickInput.js';
import {
    IOpenedAuxiliaryWindow,
    IOpenedMainWindow,
    isOpenedAuxiliaryWindow
} from '@vswork/platform/window/common/window.js';
import {
    applyZoom,
    ApplyZoomTarget,
    MAX_ZOOM_LEVEL,
    MIN_ZOOM_LEVEL
} from '@vswork/platform/window/electron-browser/window.js';
import {
    isSingleFolderWorkspaceIdentifier,
    isWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';

import { IsAuxiliaryWindowContext, IsWindowAlwaysOnTopContext } from '../../common/contextkeys.js';
import { IHostService } from '../../services/host/browser/host.js';

export class CloseWindowAction extends Action2 {
    static readonly ID = 'workbench.action.closeWindow';

    constructor() {
        super({
            id: CloseWindowAction.ID,
            title: {
                ...localize2('closeWindow', 'Close Window'),
                mnemonicTitle: localize({ key: 'miCloseWindow', comment: ['&& denotes a mnemonic'] }, 'Clos&&e Window')
            },
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                mac: { primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyW },
                linux: { primary: KeyMod.Alt | KeyCode.F4, secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyW] },
                win: { primary: KeyMod.Alt | KeyCode.F4, secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyW] }
            },
            menu: { id: MenuId.MenubarFileMenu, group: '6_close', order: 4 }
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);

        return nativeHostService.closeWindow({ targetWindowId: getActiveWindow().vscodeWindowId });
    }
}

export class CloseOtherWindowsAction extends Action2 {
    private static readonly ID = 'workbench.action.closeOtherWindows';

    constructor() {
        super({
            id: CloseOtherWindowsAction.ID,
            title: localize2('closeOtherWindows', 'Close Other Windows'),
            f1: true
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);

        const currentWindowId = getActiveWindow().vscodeWindowId;
        const windows = await nativeHostService.getWindows({ includeAuxiliaryWindows: false });

        for (const window of windows) {
            if (window.id !== currentWindowId) {
                nativeHostService.closeWindow({ targetWindowId: window.id })?.catch(onUnexpectedError);
            }
        }
    }
}

abstract class BaseZoomAction extends Action2 {
    private static readonly ZOOM_LEVEL_SETTING_KEY = 'window.zoomLevel';
    private static readonly ZOOM_PER_WINDOW_SETTING_KEY = 'window.zoomPerWindow';

    protected async setZoomLevel(accessor: ServicesAccessor, levelOrReset: number | true): Promise<void> {
        const configurationService = accessor.get(IConfigurationService);

        let target: ApplyZoomTarget;
        if (configurationService.getValue(BaseZoomAction.ZOOM_PER_WINDOW_SETTING_KEY) !== false) {
            target = ApplyZoomTarget.ACTIVE_WINDOW;
        } else {
            target = ApplyZoomTarget.ALL_WINDOWS;
        }

        let level: number;
        if (typeof levelOrReset === 'number') {
            level = Math.round(levelOrReset); // prevent fractional zoom levels
        } else {
            // reset to 0 when we apply to all windows
            if (target === ApplyZoomTarget.ALL_WINDOWS) {
                level = 0;
            }

            // otherwise, reset to the default zoom level
            else {
                const defaultLevel = configurationService.getValue(BaseZoomAction.ZOOM_LEVEL_SETTING_KEY);
                if (typeof defaultLevel === 'number') {
                    level = defaultLevel;
                } else {
                    level = 0;
                }
            }
        }

        if (level > MAX_ZOOM_LEVEL || level < MIN_ZOOM_LEVEL) {
            return; // https://github.com/microsoft/vscode/issues/48357
        }

        if (target === ApplyZoomTarget.ALL_WINDOWS) {
            await configurationService.updateValue(BaseZoomAction.ZOOM_LEVEL_SETTING_KEY, level);
        }

        applyZoom(level, target);
    }
}

export class ZoomInAction extends BaseZoomAction {
    constructor() {
        super({
            id: 'workbench.action.zoomIn',
            title: {
                ...localize2('zoomIn', 'Zoom In'),
                mnemonicTitle: localize({ key: 'miZoomIn', comment: ['&& denotes a mnemonic'] }, '&&Zoom In')
            },
            category: Categories.View,
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyMod.CtrlCmd | KeyCode.Equal,
                secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Equal, KeyMod.CtrlCmd | KeyCode.NumpadAdd]
            },
            menu: { id: MenuId.MenubarAppearanceMenu, group: '5_zoom', order: 1 }
        });
    }

    override run(accessor: ServicesAccessor): Promise<void> {
        return super.setZoomLevel(accessor, getZoomLevel(getActiveWindow()) + 1);
    }
}

export class ZoomOutAction extends BaseZoomAction {
    constructor() {
        super({
            id: 'workbench.action.zoomOut',
            title: {
                ...localize2('zoomOut', 'Zoom Out'),
                mnemonicTitle: localize({ key: 'miZoomOut', comment: ['&& denotes a mnemonic'] }, '&&Zoom Out')
            },
            category: Categories.View,
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyMod.CtrlCmd | KeyCode.Minus,
                secondary: [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Minus, KeyMod.CtrlCmd | KeyCode.NumpadSubtract],
                linux: { primary: KeyMod.CtrlCmd | KeyCode.Minus, secondary: [KeyMod.CtrlCmd | KeyCode.NumpadSubtract] }
            },
            menu: { id: MenuId.MenubarAppearanceMenu, group: '5_zoom', order: 2 }
        });
    }

    override run(accessor: ServicesAccessor): Promise<void> {
        return super.setZoomLevel(accessor, getZoomLevel(getActiveWindow()) - 1);
    }
}

export class ZoomResetAction extends BaseZoomAction {
    constructor() {
        super({
            id: 'workbench.action.zoomReset',
            title: {
                ...localize2('zoomReset', 'Reset Zoom'),
                mnemonicTitle: localize({ key: 'miZoomReset', comment: ['&& denotes a mnemonic'] }, '&&Reset Zoom')
            },
            category: Categories.View,
            f1: true,
            keybinding: { weight: KeybindingWeight.WorkbenchContrib, primary: KeyMod.CtrlCmd | KeyCode.Numpad0 },
            menu: { id: MenuId.MenubarAppearanceMenu, group: '5_zoom', order: 3 }
        });
    }

    override run(accessor: ServicesAccessor): Promise<void> {
        return super.setZoomLevel(accessor, true);
    }
}

abstract class BaseSwitchWindow extends Action2 {
    private readonly closeWindowAction: IQuickInputButton = {
        iconClass: ThemeIcon.asClassName(Codicon.removeClose),
        tooltip: localize('close', 'Close Window')
    };

    private readonly closeDirtyWindowAction: IQuickInputButton = {
        iconClass: 'dirty-window ' + ThemeIcon.asClassName(Codicon.closeDirty),
        tooltip: localize('close', 'Close Window'),
        alwaysVisible: true
    };

    private readonly closeActiveWindowAction: IQuickInputButton = {
        iconClass: 'active-window ' + ThemeIcon.asClassName(Codicon.windowActive),
        tooltip: localize('closeActive', 'Close Active Window'),
        alwaysVisible: true
    };

    protected abstract isQuickNavigate(): boolean;

    override async run(accessor: ServicesAccessor): Promise<void> {
        const quickInputService = accessor.get(IQuickInputService);
        const keybindingService = accessor.get(IKeybindingService);
        const modelService = accessor.get(IModelService);
        const languageService = accessor.get(ILanguageService);
        const nativeHostService = accessor.get(INativeHostService);

        const currentWindowId = getActiveWindow().vscodeWindowId;

        const windows = await nativeHostService.getWindows({ includeAuxiliaryWindows: true });

        const mainWindows = new Set<IOpenedMainWindow>();
        const mapMainWindowToAuxiliaryWindows = new Map<number, Set<IOpenedAuxiliaryWindow>>();
        for (const window of windows) {
            if (isOpenedAuxiliaryWindow(window)) {
                let auxiliaryWindows = mapMainWindowToAuxiliaryWindows.get(window.parentId);
                if (!auxiliaryWindows) {
                    auxiliaryWindows = new Set<IOpenedAuxiliaryWindow>();
                    mapMainWindowToAuxiliaryWindows.set(window.parentId, auxiliaryWindows);
                }
                auxiliaryWindows.add(window);
            } else {
                mainWindows.add(window);
            }
        }

        interface IWindowPickItem extends IQuickPickItem {
            readonly windowId: number;
        }

        function isWindowPickItem(candidate: unknown): candidate is IWindowPickItem {
            const windowPickItem = candidate as IWindowPickItem | undefined;

            return typeof windowPickItem?.windowId === 'number';
        }

        const picks: Array<QuickPickInput<IWindowPickItem>> = [];
        for (const window of mainWindows) {
            const auxiliaryWindows = mapMainWindowToAuxiliaryWindows.get(window.id);
            if (mapMainWindowToAuxiliaryWindows.size > 0) {
                picks.push({
                    type: 'separator',
                    label: auxiliaryWindows ? localize('windowGroup', 'window group') : undefined
                });
            }

            const resource = window.filename
                ? URI.file(window.filename)
                : isSingleFolderWorkspaceIdentifier(window.workspace)
                  ? window.workspace.uri
                  : isWorkspaceIdentifier(window.workspace)
                    ? window.workspace.configPath
                    : undefined;
            const fileKind = window.filename
                ? FileKind.FILE
                : isSingleFolderWorkspaceIdentifier(window.workspace)
                  ? FileKind.FOLDER
                  : isWorkspaceIdentifier(window.workspace)
                    ? FileKind.ROOT_FOLDER
                    : FileKind.FILE;
            const pick: IWindowPickItem = {
                windowId: window.id,
                label: window.title,
                ariaLabel: window.dirty
                    ? localize('windowDirtyAriaLabel', '{0}, window with unsaved changes', window.title)
                    : window.title,
                iconPath: window.iconPath ? { dark: window.iconPath } : undefined,
                iconClasses: window.iconPath
                    ? undefined
                    : getIconClasses(modelService, languageService, resource, fileKind),
                description: currentWindowId === window.id ? localize('current', 'Current Window') : undefined,
                buttons: window.dirty
                    ? [this.closeDirtyWindowAction]
                    : currentWindowId === window.id
                      ? [this.closeActiveWindowAction]
                      : [this.closeWindowAction]
            };
            picks.push(pick);

            if (auxiliaryWindows) {
                for (const auxiliaryWindow of auxiliaryWindows) {
                    const pick: IWindowPickItem = {
                        windowId: auxiliaryWindow.id,
                        label: auxiliaryWindow.title,
                        iconClasses: getIconClasses(
                            modelService,
                            languageService,
                            auxiliaryWindow.filename ? URI.file(auxiliaryWindow.filename) : undefined,
                            FileKind.FILE
                        ),
                        description:
                            currentWindowId === auxiliaryWindow.id ? localize('current', 'Current Window') : undefined,
                        buttons:
                            currentWindowId === auxiliaryWindow.id
                                ? [this.closeActiveWindowAction]
                                : [this.closeWindowAction]
                    };
                    picks.push(pick);
                }
            }
        }

        const pick = await quickInputService.pick(picks, {
            contextKey: 'inWindowsPicker',
            activeItem: (() => {
                for (let i = 0; i < picks.length; i++) {
                    const pick = picks[i];
                    if (isWindowPickItem(pick) && pick.windowId === currentWindowId) {
                        let nextPick = picks[i + 1]; // try to select next window unless it's a separator
                        if (isWindowPickItem(nextPick)) {
                            return nextPick;
                        }

                        nextPick = picks[i + 2]; // otherwise try to select the next window after the separator
                        if (isWindowPickItem(nextPick)) {
                            return nextPick;
                        }
                    }
                }

                return undefined;
            })(),
            placeHolder: localize('switchWindowPlaceHolder', 'Select a window to switch to'),
            quickNavigate: this.isQuickNavigate()
                ? { keybindings: keybindingService.lookupKeybindings(this.desc.id) }
                : undefined,
            hideInput: this.isQuickNavigate(),
            onDidTriggerItemButton: handleAsync(async (context) => {
                await nativeHostService.closeWindow({ targetWindowId: context.item.windowId });
                context.removeItem();
            })
        });

        if (pick) {
            nativeHostService.focusWindow({ targetWindowId: pick.windowId })?.catch(onUnexpectedError);
        }
    }
}

export class SwitchWindowAction extends BaseSwitchWindow {
    constructor() {
        super({
            id: 'workbench.action.switchWindow',
            title: localize2('switchWindow', 'Switch Window...'),
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: 0,
                mac: { primary: KeyMod.WinCtrl | KeyCode.KeyW }
            }
        });
    }

    protected isQuickNavigate(): boolean {
        return false;
    }
}

export class QuickSwitchWindowAction extends BaseSwitchWindow {
    constructor() {
        super({
            id: 'workbench.action.quickSwitchWindow',
            title: localize2('quickSwitchWindow', 'Quick Switch Window...'),
            f1: false // hide quick pickers from command palette to not confuse with the other entry that shows a input field
        });
    }

    protected isQuickNavigate(): boolean {
        return true;
    }
}

export class SwitchToMainWindowAction extends Action2 {
    constructor() {
        super({
            id: 'workbench.action.switchToMainWindow',
            title: localize2('switchToMainWindow', 'Switch to Main Window'),
            f1: true,
            precondition: IsAuxiliaryWindowContext
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);
        return nativeHostService.focusWindow({ targetWindowId: mainWindow.vscodeWindowId });
    }
}

export class FocusWindowAction extends Action2 {
    static readonly ID = 'workbench.action.focusWindow';

    constructor() {
        super({ id: FocusWindowAction.ID, title: localize2('focusWindow', 'Focus Window'), f1: true });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const hostService = accessor.get(IHostService);

        // Bring the current window to the foreground and focus it. `FocusMode.Force` is used because
        // the application may not be active (for example when this runs from a system-wide keybinding
        // while another app owns OS focus). This makes it usable as the first step of a `runCommands`
        // chain that reveals the window before running a command which surfaces UI in it (e.g. Quick
        // Open).
        await hostService.focus(getActiveWindow(), { mode: FocusMode.Force });
    }
}

function canRunNativeTabsHandler(accessor: ServicesAccessor): boolean {
    if (!isMacintosh) {
        return false;
    }

    const configurationService = accessor.get(IConfigurationService);
    return configurationService.getValue<unknown>('window.nativeTabs') === true;
}

export const NewWindowTabHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).newWindowTab();
};

export const ShowPreviousWindowTabHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).showPreviousWindowTab();
};

export const ShowNextWindowTabHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).showNextWindowTab();
};

export const MoveWindowTabToNewWindowHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).moveWindowTabToNewWindow();
};

export const MergeWindowTabsHandlerHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).mergeAllWindowTabs();
};

export const ToggleWindowTabsBarHandler: ICommandHandler = function (accessor: ServicesAccessor) {
    if (!canRunNativeTabsHandler(accessor)) {
        return;
    }

    return accessor.get(INativeHostService).toggleWindowTabsBar();
};

export class ToggleWindowAlwaysOnTopAction extends Action2 {
    static readonly ID = 'workbench.action.toggleWindowAlwaysOnTop';

    constructor() {
        super({
            id: ToggleWindowAlwaysOnTopAction.ID,
            title: localize2('toggleWindowAlwaysOnTop', 'Toggle Window Always on Top'),
            f1: true
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);

        return nativeHostService.toggleWindowAlwaysOnTop({ targetWindowId: getActiveWindow().vscodeWindowId });
    }
}

export class EnableWindowAlwaysOnTopAction extends Action2 {
    static readonly ID = 'workbench.action.enableWindowAlwaysOnTop';

    constructor() {
        super({
            id: EnableWindowAlwaysOnTopAction.ID,
            title: localize('enableWindowAlwaysOnTop', 'Turn On Always on Top'),
            icon: Codicon.pin,
            menu: {
                id: MenuId.LayoutControlMenu,
                when: ContextKeyExpr.and(IsWindowAlwaysOnTopContext.toNegated(), IsAuxiliaryWindowContext),
                order: 1,
                group: 'navigation'
            }
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);

        return nativeHostService.setWindowAlwaysOnTop(true, { targetWindowId: getActiveWindow().vscodeWindowId });
    }
}

export class DisableWindowAlwaysOnTopAction extends Action2 {
    static readonly ID = 'workbench.action.disableWindowAlwaysOnTop';

    constructor() {
        super({
            id: DisableWindowAlwaysOnTopAction.ID,
            title: localize('disableWindowAlwaysOnTop', 'Turn Off Always on Top'),
            icon: Codicon.pinned,
            menu: [
                {
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsWindowAlwaysOnTopContext, IsAuxiliaryWindowContext),
                    order: 1,
                    group: 'navigation'
                },
                {
                    // Main windows only indicate the state while it is on, ahead of the layout toggles
                    id: MenuId.LayoutControlMenu,
                    when: ContextKeyExpr.and(IsWindowAlwaysOnTopContext, IsAuxiliaryWindowContext.toNegated()),
                    order: -1,
                    group: 'navigation'
                }
            ]
        });
    }

    override async run(accessor: ServicesAccessor): Promise<void> {
        const nativeHostService = accessor.get(INativeHostService);

        return nativeHostService.setWindowAlwaysOnTop(false, { targetWindowId: getActiveWindow().vscodeWindowId });
    }
}
