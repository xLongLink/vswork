/* SPDX-License-Identifier: MIT */

import assert from 'assert';

export function createChatHarness<T extends object>(
    ctor: (abstract new (...args: never[]) => T) & { readonly prototype: T },
    fields: object = {}
): T {
    const instance: unknown = Object.create(ctor.prototype);
    assert.ok(instance instanceof ctor);
    Object.assign(instance, fields);
    return instance;
}
