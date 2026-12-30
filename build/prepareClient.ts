/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { copyCodicons } from '../web/core/build/codicons.ts';
import { apiDeclarations, writeApiProposalNames } from '../web/platform/build/apiProposalNames.ts';

const proposals = 'web/platform/src/extensions/common/extensionsApiProposals.ts';
const prerequisites: { name: string; output?: string; run: () => void | Promise<void> }[] = [
    { name: 'copy-codicons', run: copyCodicons },
    { name: 'compile-api-proposal-names', output: proposals, run: writeApiProposalNames },
    {
        name: 'compile-extension-point-names',
        output: 'web/workbench/src/services/extensions/common/extensionPoints.json',
        async run() {
            (await import('../web/workbench/build/extractExtensionPoints.ts')).writeExtensionPointNames();
        }
    }
];

export function createBuildFastPrerequisites(fullBuild: boolean, changedPaths: readonly string[]) {
    const paths = new Set(changedPaths);
    if (changedPaths.some((file) => file.startsWith(`${apiDeclarations}/`))) {
        paths.add(proposals);
    }
    const tasks = [];
    const generatedFiles = [];
    for (const { name, output } of prerequisites) {
        if (fullBuild || (output && paths.has(output))) {
            tasks.push(name);
            if (output) generatedFiles.push(output);
        }
    }
    return { tasks, clientChangedPaths: [...paths], generatedFiles };
}

export async function prepareClient(tasks = prerequisites.map(({ name }) => name)): Promise<void> {
    for (const task of tasks) {
        const prerequisite = prerequisites.find(({ name }) => name === task);
        if (!prerequisite) throw new Error(`Unknown client prerequisite: ${task}`);
        await prerequisite.run();
    }
}

if (import.meta.main) {
    prepareClient(process.argv.slice(2)).catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
