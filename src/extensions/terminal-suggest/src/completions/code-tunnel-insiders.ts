/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import {
    codeTunnelOptions,
    codeTunnelSubcommands,
    commonOptions,
    extensionManagementOptions,
    extTunnelSubcommand,
    globalTunnelOptions,
    troubleshootingOptions
} from './code';
import codeTunnelCompletionSpec from './code-tunnel';

const codeTunnelInsidersCompletionSpec: Fig.Spec = {
    ...codeTunnelCompletionSpec,
    name: 'code-tunnel-insiders',
    description: 'Visual Studio Code Insiders',
    subcommands: [...codeTunnelSubcommands, extTunnelSubcommand],
    options: [
        ...commonOptions,
        ...extensionManagementOptions('code-tunnel-insiders'),
        ...troubleshootingOptions('code-tunnel-insiders'),
        ...globalTunnelOptions,
        ...codeTunnelOptions
    ]
};

export default codeTunnelInsidersCompletionSpec;
