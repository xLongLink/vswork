/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, Event, EventEmitter } from 'vscode';

import { CANCELLATION_ERROR, toError } from './errors';

export interface PromiseAdapter<T, U> {
    (value: T, resolve: (value: U | PromiseLike<U>) => void, reject: (reason: Error) => void): void | Promise<void>;
}

/**
 * Return a promise that resolves with the next emitted event, or with some future
 * event as decided by an adapter.
 *
 * The adapter is a function that will be called with
 * `(event, resolve, reject)`. It will be called once per event until it resolves or
 * rejects.
 *
 * @param event the event
 * @param adapter controls resolution of the returned promise
 * @returns a promise that resolves or rejects as specified by the adapter
 */
export function promiseFromEvent<T, U>(
    event: Event<T>,
    adapter: PromiseAdapter<T, U>
): { promise: Promise<U>; cancel: EventEmitter<void> } {
    let subscription: Disposable;
    const cancel = new EventEmitter<void>();
    return {
        promise: new Promise<U>((resolve, reject) => {
            cancel.event(() => reject(new Error(CANCELLATION_ERROR)));
            subscription = event((value: T) => {
                try {
                    Promise.resolve(adapter(value, resolve, reject)).catch(reject);
                } catch (error) {
                    reject(toError(error));
                }
            });
        }).then(
            (result: U) => {
                subscription.dispose();
                return result;
            },
            (error) => {
                subscription.dispose();
                throw error;
            }
        ),
        cancel
    };
}

export function arrayEquals<T>(
    one: ReadonlyArray<T> | undefined,
    other: ReadonlyArray<T> | undefined,
    itemEquals: (a: T, b: T) => boolean = (a, b) => a === b
): boolean {
    if (one === other) {
        return true;
    }

    if (!one || !other) {
        return false;
    }

    if (one.length !== other.length) {
        return false;
    }

    for (let i = 0, len = one.length; i < len; i++) {
        if (!itemEquals(one[i], other[i])) {
            return false;
        }
    }

    return true;
}

export class StopWatch {
    private _startTime: number = Date.now();
    private _stopTime: number = -1;

    public stop(): void {
        this._stopTime = Date.now();
    }

    public elapsed(): number {
        if (this._stopTime !== -1) {
            return this._stopTime - this._startTime;
        }
        return Date.now() - this._startTime;
    }
}

/**
 * Runs tasks one at a time, in the order they were queued; a task that fails does not stop the
 * next. The same as `Sequencer` in `src/vs/base/common/async.ts`.
 */
export class Sequencer {
    private current: Promise<unknown> = Promise.resolve(null);

    queue<T>(promiseTask: () => Promise<T>): Promise<T> {
        return (this.current = this.current.then(
            () => promiseTask(),
            () => promiseTask()
        ));
    }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
