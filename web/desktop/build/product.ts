/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { copyCodicons } from '@vswork/core/build/codicons.ts';
import { transpileClient } from '@vswork/core/build/components.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { productOutput } from '@vswork/core/build/layout.ts';
import { runTypeScript } from '@vswork/core/build/typescript.ts';
import { checkApiProposalNames } from '@vswork/platform/build/apiProposalNames.ts';
import { runBundle } from '@vswork/workbench/build/runBundle.ts';

const root = path.resolve(import.meta.dirname, '../../..');

const steps = {
    async prepare() {
        copyCodicons();
        const { prepareExtensions } = await import('vscode-extensions/build/package.mts');
        await prepareExtensions();
    },
    typecheck: () => runTypeScript(path.join(root, 'build/config/tsconfig.json'), 'typecheck'),
    transpile: () => transpileClient(productOutput),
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
