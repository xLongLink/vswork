/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';
import { writeApiProposalNames } from './apiProposalNames.ts';

export function copyCodicons(): void {
	const source = 'node_modules/@vscode/codicons/dist/codicon.ttf';
	const destination = 'src/vs/base/browser/ui/codicons/codicon/codicon.ttf';
	try {
		fs.mkdirSync(path.dirname(destination), { recursive: true });
		fs.copyFileSync(source, destination);
	} catch (error) {
		console.error('[codicons] Error copying codicon.ttf:', error);
	}
}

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
				(await import('./extractExtensionPoints.ts')).writeExtensionPointNames();
				break;
			default:
				throw new Error(`Unknown client prerequisite: ${task}`);
		}
	}
}

if (import.meta.main) {
	main().catch(error => {
		console.error(error);
		process.exitCode = 1;
	});
}
