/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function record(value: unknown) {
    assert.ok(isRecord(value));
    return value;
}

export function parseResult(text: string) {
    return record(JSON.parse(text));
}

export function records(value: unknown): Record<string, unknown>[] {
    assert.ok(Array.isArray(value) && value.every(isRecord));
    return value;
}

export function stringValue(value: unknown) {
    assert.ok(typeof value === 'string');
    return value;
}
