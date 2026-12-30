/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function hasNetFetch(value: unknown): value is { net: { fetch: typeof fetch } } {
    return (
        typeof value === 'object' &&
        value !== null &&
        'net' in value &&
        typeof value.net === 'object' &&
        value.net !== null &&
        'fetch' in value.net &&
        typeof value.net.fetch === 'function'
    );
}

let _fetch: typeof fetch;
try {
    const electron: unknown = require('electron');
    _fetch = hasNetFetch(electron) ? electron.net.fetch : fetch;
} catch {
    _fetch = fetch;
}
export default _fetch;
