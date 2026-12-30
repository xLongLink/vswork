/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { done } from './util';

export function memoize<T>(_target: object, _key: string, descriptor: TypedPropertyDescriptor<T>): void {
    const get = descriptor.get;
    if (!get) throw new Error('Expected a getter');
    const values = new WeakMap<object, T>();
    descriptor.get = function (this: object) {
        if (!values.has(this)) values.set(this, get.call(this));
        return values.get(this)!;
    };
}

type Method<A extends unknown[], R> = (this: object, ...args: A) => R;

export function throttle<A extends unknown[]>(
    _target: object,
    _key: string,
    descriptor: TypedPropertyDescriptor<Method<A, Promise<void>>>
): void {
    const fn = descriptor.value;
    if (!fn) throw new Error('Expected a method');
    const current = new WeakMap<object, Promise<void>>();
    const next = new WeakMap<object, Promise<void>>();
    descriptor.value = function trigger(this: object, ...args: A): Promise<void> {
        const queued = next.get(this);
        if (queued) return queued;
        const running = current.get(this);
        if (running) {
            const pending = done(running).then(() => {
                next.delete(this);
                return trigger.apply(this, args);
            });
            next.set(this, pending);
            return pending;
        }
        const result = fn.apply(this, args);
        current.set(this, result);
        const clear = () => current.delete(this);
        done(result).then(clear, clear);
        return result;
    };
}

export function sequentialize<A extends unknown[], R>(
    _target: object,
    _key: string,
    descriptor: TypedPropertyDescriptor<Method<A, Promise<R>>>
): void {
    const fn = descriptor.value;
    if (!fn) throw new Error('Expected a method');
    const current = new WeakMap<object, Promise<R>>();
    descriptor.value = function (this: object, ...args: A) {
        const run = () => fn.apply(this, args);
        const result = (current.get(this) ?? Promise.resolve()).then(run, run);
        current.set(this, result);
        return result;
    };
}

export function debounce(delay: number) {
    return <A extends unknown[]>(
        _target: object,
        _key: string,
        descriptor: TypedPropertyDescriptor<Method<A, void>>
    ): void => {
        const fn = descriptor.value;
        if (!fn) throw new Error('Expected a method');
        const timers = new WeakMap<object, NodeJS.Timeout>();
        descriptor.value = function (this: object, ...args: A) {
            clearTimeout(timers.get(this));
            timers.set(
                this,
                setTimeout(() => fn.apply(this, args), delay)
            );
        };
    };
}
