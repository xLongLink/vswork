/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { isRecord } from '../../../../src/contrib/sessions/common/sessionStorage.js';

export function parseStoredObject(raw: string): Record<string, unknown> {
    const value: unknown = JSON.parse(raw);
    assert.ok(isRecord(value));
    return value;
}

export function storedRecords(value: unknown): Record<string, unknown>[] {
    assert.ok(Array.isArray(value) && value.every(isRecord));
    return value;
}
