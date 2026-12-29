/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { copyCodicons } from '../src/core/build/codicons.ts';
import { writeApiProposalNames } from '../src/platform/build/apiProposalNames.ts';

async function main(): Promise<void> {
    for (const task of process.argv.slice(2)) {
        switch (task) {
            case 'copy-codicons':
                copyCodicons();
                break;
            case 'compile-api-proposal-names':
                writeApiProposalNames();
                break;
            case 'compile-extension-point-names':
                (await import('../src/workbench/build/extractExtensionPoints.ts')).writeExtensionPointNames();
                break;
            default:
                throw new Error(`Unknown client prerequisite: ${task}`);
        }
    }
}

if (import.meta.main) {
    main().catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
