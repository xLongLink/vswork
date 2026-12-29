/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@vswork/core/bootstrap-server.js'; // this MUST come before other imports as it changes global state

import { bootstrapESM } from '@vswork/core/bootstrap-esm.js';
import { product } from '@vswork/core/bootstrap-meta.js';
import { resolveNLSConfiguration } from '@vswork/core/node/nls.js';

import { configureServerModuleLookup } from './node/serverModuleLookup.js';

// NLS
const nlsConfiguration = await resolveNLSConfiguration({
    userLocale: 'en',
    osLocale: 'en',
    commit: product.commit,
    nlsMetadataHash: product.nlsMetadataHash,
    userDataPath: '',
    nlsMetadataPath: import.meta.dirname
});
process.env['VSCODE_NLS_CONFIG'] = JSON.stringify(nlsConfiguration); // required for `bootstrap-esm` to pick up NLS messages

configureServerModuleLookup(import.meta);

// Bootstrap ESM
await bootstrapESM();

// Load Server
await import('./node/server.cli.js');
