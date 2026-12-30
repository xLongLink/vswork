/* SPDX-License-Identifier: MIT */

import path from 'node:path';

import { copyCodicons } from '@vswork/core/build/codicons.ts';
import { writeISODate } from '@vswork/core/build/date.ts';
import { getVersion } from '@vswork/core/build/getVersion.ts';
import { productOutput } from '@vswork/core/build/layout.ts';
import { writeApiProposalNames } from '@vswork/platform/build/apiProposalNames.ts';
import { runBundle } from '@vswork/workbench/build/runBundle.ts';
import { bundleDirectory } from '@vswork/workbench/build/targets.ts';
import { packageNativeExtensions, packageWebExtensions, prepareExtensions } from 'vscode-extensions/build/package.mts';

import packageJson from '../../../package.json' with { type: 'json' };
import product from '../../../product.json' with { type: 'json' };

export const webAssets = ['favicon.ico', 'manifest.json', 'code-192.png', 'code-512.png'];

export async function prepareDistribution(target: 'web' | 'server' | 'server-web', includeWebExtensions = true) {
    const commit = getVersion(path.resolve(import.meta.dirname, '../../..'));
    const quality = (product as { quality?: string }).quality;
    const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;
    writeApiProposalNames();
    if (target !== 'server') copyCodicons();
    await writeISODate(productOutput);
    if (target === 'web') {
        if (includeWebExtensions) await packageWebExtensions();
    } else {
        await prepareExtensions();
    }
    await runBundle(target, true, `https://main.vscode-cdn.net/sourcemaps/${commit}/core`);
    if (target !== 'web') await packageNativeExtensions();
    return { commit, version, bundle: bundleDirectory(target, true) };
}
