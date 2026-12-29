/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { StandardKeyboardEvent } from '@vswork/core/browser/keyboardEvent.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { OperatingSystem, OS } from '@vswork/core/common/platform.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IKeyboardEvent } from '@vswork/platform/keybinding/common/keybinding.js';
import { DispatchConfig, readKeyboardConfig } from '@vswork/platform/keyboardLayout/common/keyboardConfig.js';
import {
    IKeyboardLayoutInfo,
    IKeyboardLayoutService,
    IKeyboardMapping,
    ILinuxKeyboardLayoutInfo,
    IMacKeyboardLayoutInfo,
    IWindowsKeyboardLayoutInfo,
    IWindowsKeyboardMapping
} from '@vswork/platform/keyboardLayout/common/keyboardLayout.js';
import { WAYLAND_KEYMAP_SETTING_ID } from '@vswork/platform/keyboardLayout/common/keyboardLayoutService.js';
import { CachedKeyboardMapper, IKeyboardMapper } from '@vswork/platform/keyboardLayout/common/keyboardMapper.js';

import { FallbackKeyboardMapper } from '../common/fallbackKeyboardMapper.js';
import { MacLinuxKeyboardMapper } from '../common/macLinuxKeyboardMapper.js';
import { WindowsKeyboardMapper } from '../common/windowsKeyboardMapper.js';
import { INativeKeyboardLayoutService } from './nativeKeyboardLayoutService.js';

export class KeyboardLayoutService extends Disposable implements IKeyboardLayoutService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidChangeKeyboardLayout = this._register(new Emitter<void>());
    readonly onDidChangeKeyboardLayout = this._onDidChangeKeyboardLayout.event;

    private _keyboardMapper: IKeyboardMapper | null;

    constructor(
        @INativeKeyboardLayoutService
        private readonly _nativeKeyboardLayoutService: INativeKeyboardLayoutService,
        @IConfigurationService
        private readonly _configurationService: IConfigurationService
    ) {
        super();
        this._keyboardMapper = null;

        this._register(
            this._nativeKeyboardLayoutService.onDidChangeKeyboardLayout(() => {
                this._keyboardMapper = null;
                this._onDidChangeKeyboardLayout.fire();
            })
        );

        this._register(
            _configurationService.onDidChangeConfiguration((e) => {
                if (e.affectsConfiguration('keyboard')) {
                    this._keyboardMapper = null;
                    this._onDidChangeKeyboardLayout.fire();
                }
                if (e.affectsConfiguration(WAYLAND_KEYMAP_SETTING_ID)) {
                    this._reportWaylandKeymapDefault();
                }
            })
        );
        this._reportWaylandKeymapDefault();
    }

    private _reportWaylandKeymapDefault(): void {
        if (OS === OperatingSystem.Linux) {
            // Main reads a value in the user's settings itself, but only windows know the default an experiment assigns
            this._nativeKeyboardLayoutService.setWaylandKeymapDefault(
                this._configurationService.inspect<boolean>(WAYLAND_KEYMAP_SETTING_ID).defaultValue !== false
            );
        }
    }

    public getRawKeyboardMapping(): IKeyboardMapping | null {
        return this._nativeKeyboardLayoutService.getRawKeyboardMapping();
    }

    public getCurrentKeyboardLayout(): IKeyboardLayoutInfo | null {
        return this._nativeKeyboardLayoutService.getCurrentKeyboardLayout();
    }

    public getAllKeyboardLayouts(): IKeyboardLayoutInfo[] {
        return [];
    }

    public getKeyboardMapper(): IKeyboardMapper {
        const config = readKeyboardConfig(this._configurationService);
        if (config.dispatch === DispatchConfig.KeyCode) {
            // Forcefully set to use keyCode
            return new FallbackKeyboardMapper(config.mapAltGrToCtrlAlt, OS);
        }
        if (!this._keyboardMapper) {
            this._keyboardMapper = new CachedKeyboardMapper(
                createKeyboardMapper(
                    this.getCurrentKeyboardLayout(),
                    this.getRawKeyboardMapping(),
                    config.mapAltGrToCtrlAlt
                )
            );
        }
        return this._keyboardMapper;
    }

    public validateCurrentKeyboardMapping(keyboardEvent: IKeyboardEvent): boolean {
        if (!(keyboardEvent instanceof StandardKeyboardEvent)) {
            return false;
        }
        const { code, key, isComposing } = keyboardEvent.browserEvent;
        return this._nativeKeyboardLayoutService.validateKeyPress({
            code,
            key,
            altGraphKey: keyboardEvent.altGraphKey,
            isComposing
        });
    }
}

function createKeyboardMapper(
    layoutInfo: IKeyboardLayoutInfo | null,
    rawMapping: IKeyboardMapping | null,
    mapAltGrToCtrlAlt: boolean
): IKeyboardMapper {
    const _isUSStandard = isUSStandard(layoutInfo);
    if (OS === OperatingSystem.Windows) {
        return new WindowsKeyboardMapper(_isUSStandard, <IWindowsKeyboardMapping>rawMapping, mapAltGrToCtrlAlt);
    }

    if (!rawMapping || Object.keys(rawMapping).length === 0) {
        // Looks like reading the mappings failed (most likely Mac + Japanese/Chinese keyboard layouts)
        return new FallbackKeyboardMapper(mapAltGrToCtrlAlt, OS);
    }

    if (OS === OperatingSystem.Macintosh) {
        const kbInfo = <IMacKeyboardLayoutInfo>layoutInfo;
        if (kbInfo.id === 'com.apple.keylayout.DVORAK-QWERTYCMD') {
            // Use keyCode based dispatching for DVORAK - QWERTY ⌘
            return new FallbackKeyboardMapper(mapAltGrToCtrlAlt, OS);
        }
    }

    return new MacLinuxKeyboardMapper(_isUSStandard, rawMapping, mapAltGrToCtrlAlt, OS);
}

function isUSStandard(_kbInfo: IKeyboardLayoutInfo | null): boolean {
    if (!_kbInfo) {
        return false;
    }

    if (OS === OperatingSystem.Linux) {
        const kbInfo = <ILinuxKeyboardLayoutInfo>_kbInfo;
        const layouts = kbInfo.layout.split(/,/g);
        return layouts[kbInfo.group] === 'us';
    }

    if (OS === OperatingSystem.Macintosh) {
        const kbInfo = <IMacKeyboardLayoutInfo>_kbInfo;
        return kbInfo.id === 'com.apple.keylayout.US';
    }

    if (OS === OperatingSystem.Windows) {
        const kbInfo = <IWindowsKeyboardLayoutInfo>_kbInfo;
        return kbInfo.name === '00000409';
    }

    return false;
}

registerSingleton(IKeyboardLayoutService, KeyboardLayoutService, InstantiationType.Delayed);
