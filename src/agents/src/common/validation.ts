/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isObject } from '@vswork/core/common/types.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
    return isObject(value);
}

export function hasAsciiControlCharacters(value: string): boolean {
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code < 32 || code === 127) {
            return true;
        }
    }
    return false;
}
