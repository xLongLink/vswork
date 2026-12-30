/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';

import { copyCodicons } from '../web/core/build/codicons.ts';
import { watchClientSources } from '../web/core/build/transpile.ts';
import { runTypeScript } from '../web/core/build/typescript.ts';
import { watchBuild } from '../web/core/build/watchBuild.ts';
import { MonacoGenerator } from '../web/editor/build/monacoGenerator.ts';
import { apiDeclarations, writeApiProposalNames } from '../web/platform/build/apiProposalNames.ts';
import { writeExtensionPointNames } from '../web/workbench/build/extractExtensionPoints.ts';

const watchProposals = () => watchBuild(apiDeclarations, () => writeApiProposalNames());
const watchExtensionPoints = () =>
    watchBuild(
        'web/workbench/src',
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
