/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '@vswork/core/bootstrap-cli.js'; // this MUST come before other imports as it changes global state
import { bootstrapESM } from '@vswork/core/bootstrap-esm.js';
import { product } from '@vswork/core/bootstrap-meta.js';
import { configurePortable } from '@vswork/core/bootstrap-node.js';
import { resolveNLSConfiguration } from '@vswork/core/node/nls.js';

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

// Enable portable support
configurePortable(product);

// Signal processes that we got launched as CLI
process.env['VSCODE_CLI'] = '1';

// Bootstrap ESM
await bootstrapESM();

// Load Server
await import('./node/cli.js');
