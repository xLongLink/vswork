/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getZoomLevel, isFullscreen, setFullscreen } from '@vswork/core/browser/browser.js';
import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { CodeWindow } from '@vswork/core/browser/window.js';
import { assert } from '@vswork/core/common/assert.js';
import { Barrier } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { mark } from '@vswork/core/common/performance.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import { localize } from '@vswork/core/nls.js';
import { ISandboxGlobals } from '@vswork/core/parts/sandbox/electron-browser/globals.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IRectangle } from '@vswork/platform/window/common/window.js';
import { applyZoom } from '@vswork/platform/window/electron-browser/window.js';

import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IHostService } from '../../host/browser/host.js';
import { IWorkbenchLayoutService } from '../../layout/browser/layoutService.js';
import { ShutdownReason } from '../../lifecycle/common/lifecycle.js';
import {
    AuxiliaryWindow,
    AuxiliaryWindowMode,
    BrowserAuxiliaryWindowService,
    IAuxiliaryWindow,
    IAuxiliaryWindowOpenOptions,
    IAuxiliaryWindowService
} from '../browser/auxiliaryWindowService.js';

type NativeCodeWindow = CodeWindow & { readonly vscode: ISandboxGlobals };

export class NativeAuxiliaryWindow extends AuxiliaryWindow {
    private skipUnloadConfirmation = false;

    private maximized = false;
    private alwaysOnTop = false;

    constructor(
        window: CodeWindow,
        container: HTMLElement,
        stylesHaveLoaded: Barrier,
        @IConfigurationService configurationService: IConfigurationService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IHostService hostService: IHostService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IDialogService private readonly dialogService: IDialogService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService
    ) {
        super(
            window,
            container,
            stylesHaveLoaded,
            configurationService,
            hostService,
            environmentService,
            contextMenuService,
            layoutService
        );

        if (!isMacintosh) {
            // For now, limit this to platforms that have clear maximised
            // transitions (Windows, Linux) via window buttons.
            this.handleMaximizedState();
        }

        this.handleFullScreenState()?.catch(onUnexpectedError);
        this.handleAlwaysOnTopState();
    }

    private handleMaximizedState(): void {
        (async () => {
            this.maximized = await this.nativeHostService.isMaximized({ targetWindowId: this.window.vscodeWindowId });
        })().catch(onUnexpectedError);

        this._register(
            this.nativeHostService.onDidMaximizeWindow((windowId) => {
                if (windowId === this.window.vscodeWindowId) {
                    this.maximized = true;
                }
            })
        );

        this._register(
            this.nativeHostService.onDidUnmaximizeWindow((windowId) => {
                if (windowId === this.window.vscodeWindowId) {
                    this.maximized = false;
                }
            })
        );
    }

    private handleAlwaysOnTopState(): void {
        (async () => {
            this.alwaysOnTop = await this.nativeHostService.isWindowAlwaysOnTop({
                targetWindowId: this.window.vscodeWindowId
            });
        })().catch(onUnexpectedError);

        this._register(
            this.nativeHostService.onDidChangeWindowAlwaysOnTop(({ windowId, alwaysOnTop }) => {
                if (windowId === this.window.vscodeWindowId) {
                    this.alwaysOnTop = alwaysOnTop;
                }
            })
        );
    }

    private async handleFullScreenState(): Promise<void> {
        const fullscreen = await this.nativeHostService.isFullScreen({ targetWindowId: this.window.vscodeWindowId });
        if (fullscreen) {
            setFullscreen(true, this.window);
        }
    }

    override setBounds(bounds: IRectangle): Promise<void> {
        return this.nativeHostService.positionWindow(bounds, { targetWindowId: this.window.vscodeWindowId });
    }

    protected override handleVetoBeforeClose(e: BeforeUnloadEvent, veto: string): void {
        this.handleVetoBeforeCloseAsync(e, veto).catch(onUnexpectedError);
    }

    private async handleVetoBeforeCloseAsync(e: BeforeUnloadEvent, veto: string): Promise<void> {
        this.preventUnload(e);

        await this.dialogService.error(
            veto,
            localize(
                'backupErrorDetails',
                'Try saving or reverting the editors with unsaved changes first and then try again.'
            )
        );
    }

    protected override confirmBeforeClose(e: BeforeUnloadEvent): void {
        this.confirmBeforeCloseAsync(e).catch(onUnexpectedError);
    }

    private async confirmBeforeCloseAsync(e: BeforeUnloadEvent): Promise<void> {
        if (this.skipUnloadConfirmation) {
            return;
        }

        this.preventUnload(e);

        const confirmed = await this.instantiationService.invokeFunction((accessor) =>
            NativeAuxiliaryWindow.confirmOnShutdown(accessor, ShutdownReason.CLOSE)
        );
        if (confirmed) {
            this.skipUnloadConfirmation = true;
            this.nativeHostService
                .closeWindow({ targetWindowId: this.window.vscodeWindowId })
                ?.catch(onUnexpectedError);
        }
    }

    protected override preventUnload(e: BeforeUnloadEvent): void {
        e.preventDefault();
        e.returnValue = true;
    }

    override createState(): IAuxiliaryWindowOpenOptions {
        const state = super.createState();
        const fullscreen = isFullscreen(this.window);
        return {
            ...state,
            bounds: state.bounds,
            mode: this.maximized
                ? AuxiliaryWindowMode.Maximized
                : fullscreen
                  ? AuxiliaryWindowMode.Fullscreen
                  : AuxiliaryWindowMode.Normal,
            alwaysOnTop: this.alwaysOnTop
        };
    }
}

export class NativeAuxiliaryWindowService extends BrowserAuxiliaryWindowService {
    constructor(
        @IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
        @IConfigurationService configurationService: IConfigurationService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IDialogService dialogService: IDialogService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IHostService hostService: IHostService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IContextMenuService contextMenuService: IContextMenuService
    ) {
        super(
            layoutService,
            dialogService,
            configurationService,
            telemetryService,
            hostService,
            environmentService,
            contextMenuService
        );
    }

    override async open(options?: IAuxiliaryWindowOpenOptions): Promise<IAuxiliaryWindow> {
        return super.open({
            ...options,
            alwaysOnTop: options?.alwaysOnTop ?? (await this.nativeHostService.isWindowAlwaysOnTop())
        });
    }

    protected override async resolveWindowId(auxiliaryWindow: NativeCodeWindow): Promise<number> {
        mark('code/auxiliaryWindow/willResolveWindowId');
        const windowId = await auxiliaryWindow.vscode.ipcRenderer.invoke(
            'vscode:registerAuxiliaryWindow',
            this.nativeHostService.windowId
        );
        mark('code/auxiliaryWindow/didResolveWindowId');
        assert(typeof windowId === 'number');

        return windowId;
    }

    protected override createContainer(
        auxiliaryWindow: NativeCodeWindow,
        disposables: DisposableStore,
        options?: IAuxiliaryWindowOpenOptions
    ) {
        // Zoom level (either explicitly provided or inherited from main window)
        let windowZoomLevel: number;
        if (typeof options?.zoomLevel === 'number') {
            windowZoomLevel = options.zoomLevel;
        } else {
            windowZoomLevel = getZoomLevel(getActiveWindow());
        }

        applyZoom(windowZoomLevel, auxiliaryWindow);

        return super.createContainer(auxiliaryWindow, disposables);
    }

    protected override createAuxiliaryWindow(
        targetWindow: CodeWindow,
        container: HTMLElement,
        stylesHaveLoaded: Barrier
    ): AuxiliaryWindow {
        return new NativeAuxiliaryWindow(
            targetWindow,
            container,
            stylesHaveLoaded,
            this.configurationService,
            this.nativeHostService,
            this.instantiationService,
            this.hostService,
            this.environmentService,
            this.dialogService,
            this.contextMenuService,
            this.layoutService
        );
    }
}

registerSingleton(IAuxiliaryWindowService, NativeAuxiliaryWindowService, InstantiationType.Delayed);
