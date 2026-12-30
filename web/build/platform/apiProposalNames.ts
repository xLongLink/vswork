/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import os from 'os';
import path from 'path';

export const apiDeclarations = 'web/src/vs/workbench/api/vscode-dts';
const apiProposalNamesSource = `${apiDeclarations}/**`;

function getApiProposalName(filePath: string): string | undefined {
    return /vscode\.proposed\.(?<name>[a-zA-Z\d]+)\.d\.ts$/.exec(path.basename(filePath))?.groups?.name;
}

export function generateApiProposalNames(filePaths: Iterable<string>, eol: string): string {
    const proposals = new Map<string, { proposal: string }>();

    for (const filePath of filePaths) {
        const proposalName = getApiProposalName(filePath);
        if (proposalName === undefined) {
            continue;
        }

        proposals.set(proposalName, {
            proposal: `https://raw.githubusercontent.com/microsoft/vscode/main/src/vscode-dts/vscode.proposed.${proposalName}.d.ts`
        });
    }

    const names = [...proposals.keys()].sort();
    return [
        '/*---------------------------------------------------------------------------------------------',
        ' *  Copyright (c) Microsoft Corporation. All rights reserved.',
        ' *  Licensed under the MIT License. See License.txt in the project root for license information.',
        ' *--------------------------------------------------------------------------------------------*/',
        '',
        '// THIS IS A GENERATED FILE. DO NOT EDIT DIRECTLY.',
        '',
        'const _allApiProposals = {',
        `${names
            .map((proposalName) => {
                const proposal = proposals.get(proposalName)!;
                return `\t${proposalName}: {${eol}\t\tproposal: '${proposal.proposal}',${eol}\t}`;
            })
            .join(`,${eol}`)}`,
        '};',
        'export const allApiProposals = Object.freeze<{ [proposalName: string]: Readonly<{ proposal: string }> }>(_allApiProposals);',
        'export type ApiProposalName = keyof typeof _allApiProposals;',
        ''
    ].join(eol);
}

const registry = 'web/src/vs/platform/extensions/common/extensionsApiProposals.ts';

export function writeApiProposalNames(): void {
    const existing = fs.existsSync(registry) ? fs.readFileSync(registry, 'utf8') : '';
    const contents = generateApiProposalNames(
        fs.globSync(apiProposalNamesSource),
        existing.match(/\r?\n/)?.[0] ?? os.EOL
    );
    if (contents !== existing) {
        fs.mkdirSync(path.dirname(registry), { recursive: true });
        fs.writeFileSync(registry, contents);
    }
}

export function checkApiProposalNames(repoRoot: string): void {
    const declarationsPath = path.join(repoRoot, apiDeclarations);
    // Globs allow missing directories, but validation must not silently accept missing inputs.
    fs.readdirSync(declarationsPath);
    const proposalFiles = fs
        .globSync(apiProposalNamesSource, { cwd: repoRoot })
        .map((file) => path.resolve(repoRoot, file))
        .filter((filePath) => getApiProposalName(filePath) !== undefined)
        .sort();

    if (proposalFiles.length === 0) {
        throw new Error(`No API proposal declarations found in ${declarationsPath}.`);
    }

    for (const filePath of proposalFiles) {
        fs.readFileSync(filePath);
    }

    const registryPath = path.join(repoRoot, registry);
    const updateMessage =
        'Run "bun run update-api-proposals" from the repository root and include the updated registry with your change.';
    let existing: string;
    try {
        existing = fs.readFileSync(registryPath, 'utf8');
    } catch (error) {
        throw new Error(`Cannot read API proposal registry ${registryPath}. ${updateMessage}`, { cause: error });
    }

    if (existing.replace(/\r\n/g, '\n') !== generateApiProposalNames(proposalFiles, '\n')) {
        throw new Error(`API proposal registry ${registryPath} is out of date. ${updateMessage}`);
    }
}
