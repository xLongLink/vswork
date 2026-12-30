/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IWebviewManagerService } from '@vswork/platform/webview/common/webviewManagerService.js';
import { hasNativeTitlebar } from '@vswork/platform/window/common/window.js';

export class WindowIgnoreMenuShortcutsManager {
    private readonly _isUsingNativeTitleBars: boolean;

    private readonly _webviewMainService: IWebviewManagerService;

    constructor(
        configurationService: IConfigurationService,
        mainProcessService: IMainProcessService,
        private readonly _nativeHostService: INativeHostService
    ) {
        this._isUsingNativeTitleBars = hasNativeTitlebar(configurationService);

        this._webviewMainService = ProxyChannel.toService<IWebviewManagerService>(
            mainProcessService.getChannel('webview')
        );
    }

    public didFocus(): void {
        this.setIgnoreMenuShortcuts(true);
    }

    public didBlur(): void {
        this.setIgnoreMenuShortcuts(false);
    }

    private get _shouldToggleMenuShortcutsEnablement() {
        return isMacintosh || this._isUsingNativeTitleBars;
    }

    protected setIgnoreMenuShortcuts(value: boolean) {
        if (this._shouldToggleMenuShortcutsEnablement) {
            this._webviewMainService
                .setIgnoreMenuShortcuts({ windowId: this._nativeHostService.windowId }, value)
                ?.catch(onUnexpectedError);
        }
    }
}
