/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow } from '@vswork/core/browser/dom.js';
import { isAuxiliaryWindow } from '@vswork/core/browser/window.js';
import { Delayer } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IRemoteAuthorityResolverService } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { ITunnelService } from '@vswork/platform/tunnel/common/tunnel.js';
import {
    FindInFrameOptions,
    IWebviewManagerService,
    WebviewWebContentsId,
    WebviewWindowId
} from '@vswork/platform/webview/common/webviewManagerService.js';

import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { WebviewThemeDataProvider } from '../browser/themeing.js';
import { WebviewInitInfo } from '../browser/webview.js';
import { WebviewElement } from '../browser/webviewElement.js';
import { WindowIgnoreMenuShortcutsManager } from './windowIgnoreMenuShortcutsManager.js';

/**
 * Webview backed by an iframe but that uses Electron APIs to power the webview.
 */
export class ElectronWebviewElement extends WebviewElement {
    private readonly _webviewKeyboardHandler: WindowIgnoreMenuShortcutsManager;

    private _findStarted: boolean = false;
    private _findSelectionRetained: boolean = false;
    private _cachedHtmlContent: string | undefined;

    private readonly _webviewMainService: IWebviewManagerService;
    private readonly _iframeDelayer = this._register(new Delayer<void>(200));

    protected override get platform() {
        return 'electron';
    }

    constructor(
        initInfo: WebviewInitInfo,
        webviewThemeDataProvider: WebviewThemeDataProvider,
        @IContextMenuService contextMenuService: IContextMenuService,
        @ITunnelService tunnelService: ITunnelService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IRemoteAuthorityResolverService
        remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        @ILogService logService: ILogService,
        @IConfigurationService configurationService: IConfigurationService,
        @IMainProcessService mainProcessService: IMainProcessService,
        @INotificationService notificationService: INotificationService,
        @INativeHostService private readonly _nativeHostService: INativeHostService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IAccessibilityService accessibilityService: IAccessibilityService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService
    ) {
        super(
            initInfo,
            webviewThemeDataProvider,
            configurationService,
            contextMenuService,
            notificationService,
            environmentService,
            logService,
            remoteAuthorityResolverService,
            tunnelService,
            accessibilityService,
            instantiationService,
            remoteAgentService
        );

        this._webviewKeyboardHandler = new WindowIgnoreMenuShortcutsManager(
            configurationService,
            mainProcessService,
            _nativeHostService
        );

        this._webviewMainService = ProxyChannel.toService<IWebviewManagerService>(
            mainProcessService.getChannel('webview')
        );

        if (initInfo.options.enableFindWidget) {
            this._register(
                this.onDidHtmlChange((newContent) => {
                    if ((this._findStarted || this._findSelectionRetained) && this._cachedHtmlContent !== newContent) {
                        this.stopFind(false);
                        this._cachedHtmlContent = newContent;
                    }
                })
            );

            this._register(
                this._webviewMainService.onFoundInFrame((result) => {
                    this._hasFindResult.fire(result.matches > 0);
                })
            );
        }
    }

    override dispose(): void {
        this.stopFind(false);

        // Make sure keyboard handler knows it closed (#71800)
        this._webviewKeyboardHandler.didBlur();

        super.dispose();
    }

    protected override webviewContentEndpoint(iframeId: string): string {
        return `${Schemas.vscodeWebview}://${iframeId}`;
    }

    private get findTarget(): WebviewWebContentsId | WebviewWindowId {
        const targetWindow = getWindow(this.element);
        return isAuxiliaryWindow(targetWindow)
            ? { webContentsId: targetWindow.vscodeWindowId }
            : { windowId: this._nativeHostService.windowId };
    }

    /**
     * Webviews expose a stateful find API.
     * Successive calls to find will move forward or backward through onFindResults
     * depending on the supplied options.
     *
     * @param value The string to search for. Empty strings are ignored.
     */
    public override find(value: string, previous: boolean): void {
        if (!this.element) {
            return;
        }

        if (!this._findStarted) {
            this.updateFind(value);
        } else {
            // continuing the find, so set findNext to false
            const options: FindInFrameOptions = { forward: !previous, findNext: false, matchCase: false };
            this._webviewMainService.findInFrame(this.findTarget, this.id, value, options).catch(onUnexpectedError);
        }
    }

    public override updateFind(value: string) {
        if (!value || !this.element) {
            return;
        }

        // FindNext must be true for a first request
        const options: FindInFrameOptions = { forward: true, findNext: true, matchCase: false };

        this._iframeDelayer
            .trigger(() => {
                this._findStarted = true;
                return this._webviewMainService.findInFrame(this.findTarget, this.id, value, options);
            })
            .catch(onUnexpectedError);
    }

    public override stopFind(keepSelection?: boolean): void {
        if (!this.element) {
            return;
        }
        this._iframeDelayer.cancel();
        if (this._findStarted || (this._findSelectionRetained && !keepSelection)) {
            this._webviewMainService
                .stopFindInFrame(this.findTarget, this.id, { keepSelection })
                .catch(onUnexpectedError);
            this._findSelectionRetained = !!keepSelection;
        }
        this._findStarted = false;
        this._onDidStopFind.fire();
    }

    protected override handleFocusChange(isFocused: boolean): void {
        super.handleFocusChange(isFocused);
        if (isFocused) {
            this._webviewKeyboardHandler.didFocus();
        } else {
            this._webviewKeyboardHandler.didBlur();
        }
    }
}
