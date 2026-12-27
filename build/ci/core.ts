/* SPDX-License-Identifier: MIT */

import path from 'node:path';
import { checkApiProposalNames } from '../lib/apiProposalNames.ts';
import { runEsbuildBundle, runClientTranspile } from '../lib/esbuild.ts';
import { buildExtensionMedia } from '../lib/extensionMedia.ts';
import { getVersion } from '../lib/getVersion.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { spawnTsgo } from '../lib/tsgo.ts';

const root = path.resolve(import.meta.dirname, '../..');

const steps = {
	async prepare() {
		copyCodicons();
		const { packageNonNativeExtensions } = await import('../lib/extensions.ts');
		await packageNonNativeExtensions();
		await buildExtensionMedia(false, '.build/extensions');
	},
	typecheck: () => spawnTsgo(path.join(root, 'src/tsconfig.json'), { taskName: 'tsgo-typecheck', noEmit: true }),
	transpile: () => runClientTranspile('out-build'),
	bundle: runEsbuildBundle
};

export async function runCoreCI(pr: boolean, build = steps) {
	checkApiProposalNames(process.cwd());
	await build.prepare();
	await Promise.all([build.typecheck(), build.transpile()]);
	if (pr) {
		return;
	}
	const sourceMaps = `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core`;
	await Promise.all([
		build.bundle('out-vscode-min', true, true, 'desktop', sourceMaps),
		build.bundle('out-vscode-reh-min', true, true, 'server', sourceMaps),
		build.bundle('out-vscode-reh-web-min', true, true, 'server-web', sourceMaps)
	]);
}

if (import.meta.main) {
	await runCoreCI(process.argv.includes('--pr'));
}
