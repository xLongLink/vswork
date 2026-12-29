/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from 'node:module';

import type { IProductConfiguration } from './common/product.js';

const require = createRequire(
    import.meta.url.endsWith('.ts') ? new URL('../../bootstrap-meta.ts', import.meta.url) : import.meta.url
);

function readMetadata(path: string): Record<string, unknown> {
    const data: unknown = require(path);
    if (!isMetadata(data)) throw new Error(`Invalid metadata: ${path}`);
    return data;
}

function isMetadata(data: unknown): data is Record<string, unknown> {
    return !!data && typeof data === 'object' && !Array.isArray(data);
}

let productObj: Partial<IProductConfiguration> & { BUILD_INSERT_PRODUCT_CONFIGURATION?: string } = {
    BUILD_INSERT_PRODUCT_CONFIGURATION: 'BUILD_INSERT_PRODUCT_CONFIGURATION'
}; // DO NOT MODIFY, PATCHED DURING BUILD
if (productObj.BUILD_INSERT_PRODUCT_CONFIGURATION) {
    productObj = readMetadata('../product.json'); // Running out of sources
}

let pkgObj: Record<string, unknown> = { BUILD_INSERT_PACKAGE_CONFIGURATION: 'BUILD_INSERT_PACKAGE_CONFIGURATION' }; // DO NOT MODIFY, PATCHED DURING BUILD
if (pkgObj.BUILD_INSERT_PACKAGE_CONFIGURATION) {
    pkgObj = readMetadata('../package.json'); // Running out of sources
}

if (process.env['VSCODE_DEV']) {
    try {
        Object.assign(productObj, readMetadata('../product.overrides.json'));
    } catch {
        /* ignore */
    }
}

export const product = productObj;
export const pkg = pkgObj;
