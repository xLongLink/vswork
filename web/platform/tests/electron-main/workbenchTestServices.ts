/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Promises } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';

import { IAuxiliaryWindow } from '../../src/auxiliaryWindow/electron-main/auxiliaryWindow.js';
import { NativeParsedArgs } from '../../src/environment/common/argv.js';
import {
    ILifecycleMainService,
    IRelaunchHandler,
    LifecycleMainPhase,
    ShutdownEvent,
    ShutdownReason
} from '../../src/lifecycle/electron-main/lifecycleMainService.js';
import { IStateService } from '../../src/state/node/state.js';
import { ICodeWindow, UnloadReason } from '../../src/window/electron-main/window.js';

export class TestLifecycleMainService implements ILifecycleMainService {
    _serviceBrand: undefined;

    onBeforeShutdown = Event.None;

    private readonly _onWillShutdown = new Emitter<ShutdownEvent>();
    readonly onWillShutdown = this._onWillShutdown.event;

    async fireOnWillShutdown(): Promise<void> {
        const joiners: Promise<void>[] = [];

        this._onWillShutdown.fire({
            reason: ShutdownReason.QUIT,
            join(id, promise) {
                joiners.push(promise);
            }
        });

        await Promises.settled(joiners);
    }

    onWillLoadWindow = Event.None;
    onBeforeCloseWindow = Event.None;

    wasRestarted = false;
    willRestart = false;
    quitRequested = false;

    phase = LifecycleMainPhase.Ready;

    registerWindow(_window: ICodeWindow): void {}
    registerAuxWindow(_auxWindow: IAuxiliaryWindow): void {}
    async reload(_window: ICodeWindow, _cli?: NativeParsedArgs): Promise<void> {}
    unload(_window: ICodeWindow, _reason: UnloadReason): Promise<boolean> {
        return Promise.resolve(true);
    }
    setRelaunchHandler(_handler: IRelaunchHandler): void {}
    async relaunch(_options?: { addArgs?: string[] | undefined; removeArgs?: string[] | undefined }): Promise<void> {}
    quit(_willRestart?: boolean): Promise<boolean> {
        return Promise.resolve(true);
    }
    async kill(_code?: number): Promise<void> {}
    async when(_phase: LifecycleMainPhase): Promise<void> {}
}

export class InMemoryTestStateMainService implements IStateService {
    _serviceBrand: undefined;

    private readonly data = new Map<string, object | string | number | boolean | undefined | null>();

    setItem(key: string, data?: object | string | number | boolean | null): void {
        this.data.set(key, data);
    }

    setItems(items: readonly { key: string; data?: object | string | number | boolean | undefined | null }[]): void {
        for (const { key, data } of items) {
            this.data.set(key, data);
        }
    }

    getItem<T>(key: string): T | undefined {
        return this.data.get(key) as T | undefined;
    }

    removeItem(key: string): void {
        this.data.delete(key);
    }

    async close(): Promise<void> {}
}
