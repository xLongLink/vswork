/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { MonacoGenerator } from '../../src/editor/build/monacoGenerator.ts';
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { writeExtensionPointNames } from '../lib/extractExtensionPoints.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { runTypeScript } from '../lib/typescript.ts';
import { watchBuild } from '../lib/watchBuild.ts';
import { watchClientSources } from './transpile.ts';

const watchProposals = () => watchBuild('src/vscode-dts', () => writeApiProposalNames());
const watchExtensionPoints = () =>
    watchBuild(
        'src/workbench/src',
        () => writeExtensionPointNames(),
        (file) => file.endsWith('.ts')
    );
const watchCodicons = () => watchBuild('node_modules/@vscode/codicons/dist', () => copyCodicons());

async function watchClient() {
    new MonacoGenerator(true).execute();
    await watchClientSources(async () => {
        const start = Date.now();
        console.log('Starting compilation...');
        let errors = 0;
        try {
            await runTypeScript(path.resolve('build/config/tsconfig.json'), 'watch-client-noEmit');
        } catch (error) {
            errors++;
            throw error;
        } finally {
            console.log(`Finished compilation with ${errors} errors after ${Date.now() - start} ms`);
        }
    });
}

if (import.meta.main) {
    Promise.all([watchClient(), watchProposals(), watchExtensionPoints(), watchCodicons()]).catch((error) => {
        console.error(error);
        process.exit(1);
    });
}
