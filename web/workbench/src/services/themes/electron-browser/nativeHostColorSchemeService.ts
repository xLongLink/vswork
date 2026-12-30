/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isBoolean, isObject } from '@vswork/core/common/types.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IColorScheme } from '@vswork/platform/window/common/window.js';

import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { ILifecycleService, StartupKind } from '../../lifecycle/common/lifecycle.js';
import { IHostColorSchemeService } from '../common/hostColorSchemeService.js';

export class NativeHostColorSchemeService extends Disposable implements IHostColorSchemeService {
    // we remember the last color scheme value to restore for reloaded window
    static readonly STORAGE_KEY = 'HostColorSchemeData';

    declare readonly _serviceBrand: undefined;

    private readonly _onDidChangeColorScheme = this._register(new Emitter<void>());
    readonly onDidChangeColorScheme = this._onDidChangeColorScheme.event;

    public dark: boolean;
    public highContrast: boolean;

    constructor(
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @INativeWorkbenchEnvironmentService
        environmentService: INativeWorkbenchEnvironmentService,
        @IStorageService private storageService: IStorageService,
        @ILifecycleService lifecycleService: ILifecycleService
    ) {
        super();

        // register listener with the OS
        this._register(this.nativeHostService.onDidChangeColorScheme((scheme) => this.update(scheme)));

        let initial = environmentService.window.colorScheme;
        if (lifecycleService.startupKind === StartupKind.ReloadedWindow) {
            initial = this.getStoredValue(initial);
        }
        this.dark = initial.dark;
        this.highContrast = initial.highContrast;

        // fetch the actual value from the OS
        this.nativeHostService
            .getOSColorScheme()
            .then((scheme) => this.update(scheme))
            .catch(onUnexpectedError);
    }

    private getStoredValue(dftl: IColorScheme): IColorScheme {
        const stored = this.storageService.get(NativeHostColorSchemeService.STORAGE_KEY, StorageScope.APPLICATION);
        if (stored) {
            try {
                const scheme: unknown = JSON.parse(stored);
                if (
                    isObject(scheme) &&
                    'highContrast' in scheme &&
                    'dark' in scheme &&
                    isBoolean(scheme.highContrast) &&
                    isBoolean(scheme.dark)
                ) {
                    return { highContrast: scheme.highContrast, dark: scheme.dark };
                }
            } catch {
                // ignore
            }
        }
        return dftl;
    }

    private update({ highContrast, dark }: IColorScheme) {
        if (dark !== this.dark || highContrast !== this.highContrast) {
            this.dark = dark;
            this.highContrast = highContrast;
            this.storageService.store(
                NativeHostColorSchemeService.STORAGE_KEY,
                JSON.stringify({ highContrast, dark }),
                StorageScope.APPLICATION,
                StorageTarget.MACHINE
            );
            this._onDidChangeColorScheme.fire();
        }
    }
}

registerSingleton(IHostColorSchemeService, NativeHostColorSchemeService, InstantiationType.Delayed);
