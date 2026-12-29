/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '@vswork/core/common/event.js';
import { LRUCache } from '@vswork/core/common/map.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    IStorageService,
    StorageScope,
    StorageTarget,
    WillSaveStateReason
} from '@vswork/platform/storage/common/storage.js';

export interface IOutputPartState {
    height: number;
    webviewState?: string;
    showingSource?: boolean;
    /** Set while the height no longer follows the content, because the content kept changing it. The hold applies at that chat width only, and only while the hash still matches everything else that the content is laid out from, such as its text and font. */
    heightHold?: { readonly width: number; readonly layoutHash: number };
}

export const IChatOutputPartStateCache = createDecorator<IChatOutputPartStateCache>('IChatOutputPartStateCache');

export interface IChatOutputPartStateCache {
    readonly _serviceBrand: undefined;

    get(key: string): IOutputPartState | undefined;
    set(key: string, state: IOutputPartState): void;
}

const CACHE_STORAGE_KEY = 'chat/outputPartStateCache';
const LEGACY_CACHE_STORAGE_KEY = 'chat/toolOutputStateCache';
const CACHE_LIMIT = 100;

export class ChatOutputPartStateCache implements IChatOutputPartStateCache {
    declare readonly _serviceBrand: undefined;

    private readonly _cache = new LRUCache<string, IOutputPartState>(CACHE_LIMIT, 0.75);

    constructor(@IStorageService storageService: IStorageService) {
        const raw = storageService.get(
            CACHE_STORAGE_KEY,
            StorageScope.WORKSPACE,
            storageService.get(LEGACY_CACHE_STORAGE_KEY, StorageScope.WORKSPACE, '{}')
        );
        this._deserialize(raw);

        const onWillSaveStateBecauseOfShutdown = Event.filter(
            storageService.onWillSaveState,
            (e) => e.reason === WillSaveStateReason.SHUTDOWN
        );
        Event.once(onWillSaveStateBecauseOfShutdown)(() => {
            storageService.store(CACHE_STORAGE_KEY, this._serialize(), StorageScope.WORKSPACE, StorageTarget.MACHINE);
        });
    }

    get(key: string): IOutputPartState | undefined {
        return this._cache.get(key);
    }

    set(key: string, state: IOutputPartState): void {
        this._cache.set(key, state);
    }

    private _serialize(): string {
        const data = Object.create(null) as Record<string, IOutputPartState>;
        for (const [key, value] of this._cache) {
            data[key] = value;
        }
        return JSON.stringify(data);
    }

    private _deserialize(raw: string): void {
        try {
            const data = JSON.parse(raw) as Record<string, Partial<IOutputPartState>>;
            for (const key in data) {
                const state = data[key];
                if (typeof state.height === 'number') {
                    this._cache.set(key, {
                        height: state.height,
                        webviewState: typeof state.webviewState === 'string' ? state.webviewState : undefined,
                        showingSource: typeof state.showingSource === 'boolean' ? state.showingSource : undefined,
                        heightHold:
                            typeof state.heightHold?.width === 'number' &&
                            typeof state.heightHold.layoutHash === 'number'
                                ? { width: state.heightHold.width, layoutHash: state.heightHold.layoutHash }
                                : undefined
                    });
                }
            }
        } catch {
            // ignore parse errors
        }
    }
}

registerSingleton(IChatOutputPartStateCache, ChatOutputPartStateCache, InstantiationType.Delayed);
