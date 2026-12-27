/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { writeExtensionPointNames } from '../lib/extractExtensionPoints.ts';
import { MonacoGenerator } from '../lib/monacoGenerator.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { spawnTsgo } from '../lib/tsgo.ts';
import { watchBuild } from '../lib/watchBuild.ts';

export const watchProposals = () => watchBuild('src/vscode-dts', async () => writeApiProposalNames());
export const watchExtensionPoints = () => watchBuild('src/vs/workbench', async () => writeExtensionPointNames(), file => file.endsWith('.ts'));
export const watchCodicons = () => watchBuild('node_modules/@vscode/codicons/dist', async () => copyCodicons());

export async function watchClient() {
	new MonacoGenerator(true).execute();
	await watchBuild('src', async () => {
		const start = Date.now();
		console.log('Starting compilation...');
		let errors = 0;
		try {
			await spawnTsgo(path.resolve('src/tsconfig.json'), { taskName: 'watch-client-noEmit', noEmit: true });
		} catch (error) {
			errors++;
			throw error;
		} finally {
			console.log(`Finished compilation with ${errors} errors after ${Date.now() - start} ms`);
		}
	});
}

if (import.meta.main) {
	Promise.all([watchClient(), watchProposals(), watchExtensionPoints(), watchCodicons()]).catch(error => {
		console.error(error);
		process.exit(1);
	});
}
