/* SPDX-License-Identifier: MIT */

import { file, Glob, write } from 'bun';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import packageJson from '../../package.json' with { type: 'json' };
import product from '../../product.json' with { type: 'json' };
import { writeApiProposalNames } from '../lib/apiProposalNames.ts';
import { createGlobFilter } from '../lib/changedFiles.ts';
import { writeISODate } from '../lib/date.ts';
import { getFlatProductionDependencies, moduleIgnorePatterns } from '../lib/dependencies.ts';
import { runEsbuildBundle } from '../lib/esbuild.ts';
import { getVersion } from '../lib/getVersion.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { mapWithConcurrency, MAX_CONCURRENT_FILE_OPERATIONS, UTF8_BOM } from '../next/transpile.ts';
import { packageWebExtensions } from './extensions.ts';

const root = path.resolve(import.meta.dirname, '../..');
const runtime = path.join(root, 'build/runtimes/web');
const destination = path.resolve(root, '../vscode-web');
const assets = new Glob('**/*');

async function packageWeb(bundle: string) {
	const files = new Map<string, string>();
	const includeAsset = createGlobFilter(['**', '!**/*.{js,css}.map']);
	for (const [cwd, prefix] of [
		[bundle, 'out'],
		['.build/web/extensions', 'extensions']
	]) {
		for (const relative of assets.scanSync({ cwd, dot: prefix === 'extensions', followSymlinks: true })) {
			if (includeAsset(relative)) {
				files.set(path.join(prefix, relative), path.join(cwd, relative));
			}
		}
	}

	const { excludes, includes } = moduleIgnorePatterns(path.join(root, 'build/.webignore'));
	const includeDependency = createGlobFilter(
		['**', ...excludes, ...includes, '!**/package-lock.json', '!**/{test,tests}/**', '!node_modules/**/node_modules/**'],
		false
	);
	for (const { source, folder, base } of getFlatProductionDependencies(runtime)) {
		const prefix = path.relative(base, folder);
		for (const relative of assets.scanSync({ cwd: source })) {
			const target = path.join(prefix, relative).replaceAll('\\', '/');
			if (includeDependency(target)) {
				files.set(target, path.join(source, relative));
			}
		}
	}
	for (const name of ['favicon.ico', 'manifest.json', 'code-192.png', 'code-512.png']) {
		files.set(name, path.join(root, 'src/resources/server', name));
	}
	const license = path.join(root, 'build/runtimes/LICENSE');
	if (await file(license).exists()) {
		files.set('LICENSE', license);
	}

	const manifest = await file(path.join(runtime, 'package.json')).json();
	const quality = (product as { quality?: string }).quality;
	const version = quality && quality !== 'stable' ? `${packageJson.version}-${quality}` : packageJson.version;
	Object.assign(manifest, { name: product.nameShort, version, type: 'module' });
	await rm(destination, { recursive: true, force: true, maxRetries: 5 });
	await write(path.join(destination, 'package.json'), JSON.stringify(manifest, null, 2));
	await mapWithConcurrency([...files], MAX_CONCURRENT_FILE_OPERATIONS, async ([relative, source]) => {
		const target = path.join(destination, relative);
		await mkdir(path.dirname(target), { recursive: true });
		await copyFile(source, target);
		// Strip the UTF-8 BOM without decoding binary assets.
		const input = file(source);
		if (UTF8_BOM.equals(await input.slice(0, UTF8_BOM.length).bytes())) {
			await write(target, await input.slice(UTF8_BOM.length).bytes());
		}
	});
}

if (import.meta.main) {
	process.chdir(root);
	const minify = process.argv.includes('--minify');
	const bundle = minify ? 'out-vscode-web-min' : 'out-vscode-web';
	if (!process.argv.includes('--ci')) {
		writeApiProposalNames();
		await writeISODate('out-build')();
	}
	copyCodicons();
	await packageWebExtensions();
	const sourceMaps = minify ? `https://main.vscode-cdn.net/sourcemaps/${getVersion(root)}/core` : undefined;
	await runEsbuildBundle(bundle, minify, true, 'web', sourceMaps);
	await packageWeb(bundle);
}
