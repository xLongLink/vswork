/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { OperatingSystem, OS } from '@vswork/core/common/platform.js';
import { ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import {
    IKeyboardLayoutInfo,
    IKeyboardMapping,
    IWindowsKeyboardMapping,
    macLinuxKeyboardMappingEquals,
    windowsKeyboardMappingEquals
} from '@vswork/platform/keyboardLayout/common/keyboardLayout.js';
import {
    IKeyboardLayoutData,
    INativeKeyboardLayoutService as IBaseNativeKeyboardLayoutService
} from '@vswork/platform/keyboardLayout/common/keyboardLayoutService.js';

import { findKeyboardLayoutOfKeyPress, IKeyPress } from '../common/keyboardLayoutOfKeyPress.js';

export const INativeKeyboardLayoutService =
    createDecorator<INativeKeyboardLayoutService>('nativeKeyboardLayoutService');

export interface INativeKeyboardLayoutService {
    readonly _serviceBrand: undefined;
    readonly onDidChangeKeyboardLayout: Event<void>;
    getRawKeyboardMapping(): IKeyboardMapping | null;
    getCurrentKeyboardLayout(): IKeyboardLayoutInfo | null;
    /**
     * Switches to the layout that produced the key press when the current one can't have produced it, and returns
     * whether it switched. Only on Linux, where the main process provides every layout of the keymap.
     */
    validateKeyPress(keyPress: IKeyPress): boolean;
    /**
     * Tells the main process the default value of the `keyboard.waylandKeymap` setting, which experiments assign.
     * It applies at the next start, unless the user's settings have a value.
     */
    setWaylandKeymapDefault(enabled: boolean): void;
}

export class NativeKeyboardLayoutService extends Disposable implements INativeKeyboardLayoutService {
    declare readonly _serviceBrand: undefined;

    private readonly _onDidChangeKeyboardLayout = this._register(new Emitter<void>());
    readonly onDidChangeKeyboardLayout = this._onDidChangeKeyboardLayout.event;

    private readonly _keyboardLayoutService: IBaseNativeKeyboardLayoutService;
    private _initPromise: Promise<void> | null;
    private _keyboardMapping: IKeyboardMapping | null;
    private _keyboardLayoutInfo: IKeyboardLayoutInfo | null;
    private _keyboardLayouts: IKeyboardLayoutData[] | undefined;

    constructor(@IMainProcessService mainProcessService: IMainProcessService) {
        super();
        this._keyboardLayoutService = ProxyChannel.toService<IBaseNativeKeyboardLayoutService>(
            mainProcessService.getChannel('keyboardLayout')
        );
        this._initPromise = null;
        this._keyboardMapping = null;
        this._keyboardLayoutInfo = null;
        this._keyboardLayouts = undefined;

        this._register(
            this._keyboardLayoutService.onDidChangeKeyboardLayout(
                async ({ keyboardLayoutInfo, keyboardMapping, keyboardLayouts }) => {
                    await this.initialize();
                    this._keyboardLayouts = keyboardLayouts;
                    if (keyboardMappingEquals(this._keyboardMapping, keyboardMapping)) {
                        // the mappings are equal
                        return;
                    }

                    this._keyboardMapping = keyboardMapping;
                    this._keyboardLayoutInfo = keyboardLayoutInfo;
                    this._onDidChangeKeyboardLayout.fire();
                }
            )
        );
    }

    public initialize(): Promise<void> {
        if (!this._initPromise) {
            this._initPromise = this._doInitialize();
        }
        return this._initPromise;
    }

    private async _doInitialize(): Promise<void> {
        const keyboardLayoutData = await this._keyboardLayoutService.getKeyboardLayoutData();
        const { keyboardLayoutInfo, keyboardMapping, keyboardLayouts } = keyboardLayoutData;
        this._keyboardMapping = keyboardMapping;
        this._keyboardLayoutInfo = keyboardLayoutInfo;
        this._keyboardLayouts = keyboardLayouts;
    }

    public getRawKeyboardMapping(): IKeyboardMapping | null {
        return this._keyboardMapping;
    }

    public getCurrentKeyboardLayout(): IKeyboardLayoutInfo | null {
        return this._keyboardLayoutInfo;
    }

    public validateKeyPress(keyPress: IKeyPress): boolean {
        if (!this._keyboardLayouts || !this._keyboardMapping) {
            return false;
        }
        const layout = findKeyboardLayoutOfKeyPress(this._keyboardMapping, this._keyboardLayouts, keyPress);
        if (!layout) {
            return false;
        }
        this._keyboardMapping = layout.keyboardMapping;
        this._keyboardLayoutInfo = layout.keyboardLayoutInfo;
        this._onDidChangeKeyboardLayout.fire();
        return true;
    }

    public setWaylandKeymapDefault(enabled: boolean): void {
        this._keyboardLayoutService.setWaylandKeymapDefault(enabled).catch(onUnexpectedError);
    }
}

function keyboardMappingEquals(a: IKeyboardMapping | null, b: IKeyboardMapping | null): boolean {
    if (OS === OperatingSystem.Windows) {
        return windowsKeyboardMappingEquals(<IWindowsKeyboardMapping | null>a, <IWindowsKeyboardMapping | null>b);
    }

    return macLinuxKeyboardMappingEquals(a, b);
}
