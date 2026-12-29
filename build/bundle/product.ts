/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { checkApiProposalNames } from '../lib/apiProposalNames.ts';
import { getVersion } from '../lib/getVersion.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { runTypeScript } from '../lib/typescript.ts';
import { transpileClient } from '../shared/index.ts';
import { runBundle } from './run.ts';

const root = path.resolve(import.meta.dirname, '../..');

const steps = {
    async prepare() {
        copyCodicons();
        const { prepareExtensions } = await import('../../src/extensions/build/package.mts');
        await prepareExtensions();
    },
    typecheck: () => runTypeScript(path.join(root, 'build/config/tsconfig.json'), 'typecheck'),
    transpile: () => transpileClient('out-build'),
    bundle: runBundle
};

export async function buildProduct(pr: boolean, build = steps) {
    checkApiProposalNames(process.cwd());
    await build.prepare();
    await Promise.all([build.typecheck(), build.transpile()]);
    if (pr) {
        return;
    }
    const sourceMaps = `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core`;
    await Promise.all([
        build.bundle('desktop', true, sourceMaps),
        build.bundle('server', true, sourceMaps),
        build.bundle('server-web', true, sourceMaps)
    ]);
}

if (import.meta.main) {
    await buildProduct(process.argv.includes('--pr'));
}
