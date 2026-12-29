/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Throttler } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { getErrorMessage, isCancellationError, onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IObservable, observableValue } from '@vswork/core/common/observable.js';

import { ICustomizationInventory } from './customizationHarnessTypes.js';

/**
 * Keeps an inventory that a harness loads asynchronously current. It loads
 * once when created and again whenever {@link onDidChange} fires. Overlapping
 * reloads are coalesced, and a failed reload keeps the last snapshot.
 */
export class CustomizationInventoryLoader<T> extends Disposable {
    private readonly _inventory = observableValue<ICustomizationInventory<T>>(this, { resolved: false, items: [] });
    readonly inventory: IObservable<ICustomizationInventory<T>> = this._inventory;

    private readonly _throttler = this._register(new Throttler());

    constructor(
        private readonly _load: (token: CancellationToken) => Promise<readonly T[]>,
        onDidChange: Event<unknown>
    ) {
        super();
        this._register(onDidChange(() => this.refresh()));
        this.refresh()?.catch(onUnexpectedError);
    }

    /** Reloads the inventory. Resolves once {@link inventory} reflects the reload. */
    refresh(): Promise<void> {
        if (this._store.isDisposed) {
            return Promise.resolve();
        }
        return this._throttler.queue(async (token) => {
            try {
                const items = await this._load(token);
                if (!token.isCancellationRequested) {
                    this._inventory.set({ resolved: true, items }, undefined);
                }
            } catch (error) {
                if (token.isCancellationRequested || isCancellationError(error)) {
                    return;
                }
                const previous = this._inventory.get();
                this._inventory.set(
                    { resolved: previous.resolved, items: previous.items, error: getErrorMessage(error) },
                    undefined
                );
            }
        });
    }
}
