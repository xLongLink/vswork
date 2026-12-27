/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Transpiler } from 'bun';
import type * as esbuild from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';
import { nlsPlugin, createNLSCollector, finalizeNLS, postProcessNLS } from './nls-plugin.ts';
import { convertPrivateFields, adjustSourceMap, type ConvertPrivateFieldsResult } from './private-to-property.ts';
import { rewriteSourceMappingURL } from './source-map-url.ts';
import { getVersion } from '../lib/getVersion.ts';
import { getGitCommitDate } from '../lib/date.ts';
import product from '../../product.json' with { type: 'json' };
import packageJson from '../../package.json' with { type: 'json' };
import { copyResources } from './resources.ts';
import { optimizeSvgFiles } from './svg.ts';
import { assertOneByteStartupBundle, bundleAssetLoaders, desktopWorkbenchEntryPoint, getBundleOptions } from './bundle.ts';
import { compileEarlyBootstraps, compileLocalizedScripts, compileStandaloneFiles } from './standalone.ts';
import { copyMobileLibraries, mobileDirectory, mobilePlugin, mobileQuality, packageMobileExtensions, prepareMobile, writeMobileManifest } from './mobile.ts';
import { parseArgs } from 'node:util';
import { bundleDirectory, getBootstrapEntryPointsForTarget, getEntryPointsForTarget, getCssBundleEntryPointsForTarget, isBundleTarget, isExtensionHostBundle, type BuildTarget } from './targets.ts';
import { cssExternalPlugin, inlineMinimistPlugin, fileContentMapperPlugin } from './plugins.ts';

const REPO_ROOT = path.dirname(path.dirname(import.meta.dirname));
const commit = getVersion(REPO_ROOT);
const quality = (product as { quality?: string }).quality;
const version = (quality && quality !== 'stable') ? `${packageJson.version}-${quality}` : packageJson.version;
const SRC_DIR = 'src';

async function bundleMobile() {
	const outDir = `${mobileDirectory}/out`;
	const release = await prepareMobile(REPO_ROOT, outDir);
	try {
		mobileQuality(quality, process.env['VSCODE_QUALITY']);
		await packageMobileExtensions(REPO_ROOT);
		await bundleToOutput('mobile', outDir, true);
	} finally {
		await release();
	}
}

async function bundleToOutput(target: BuildTarget, outDir: string, doMinify: boolean, sourceMapBaseUrl?: string): Promise<void> {
	const mobile = target === 'mobile';
	const outDirPath = path.join(REPO_ROOT, outDir);
	await fs.promises.rm(outDirPath, { recursive: true, force: true });

	// Write build date file (used by packaging to embed in product.json).
	// Reuse the date from out-build/date if it exists (written by the
	// writeISODate task) so that all parallel bundle outputs share the same
	// timestamp - this is required for deterministic builds (e.g. macOS Universal).
	await fs.promises.mkdir(outDirPath, { recursive: true });
	let buildDate: string;
	try {
		buildDate = await fs.promises.readFile(path.join(REPO_ROOT, 'out-build', 'date'), 'utf8');
	} catch {
		buildDate = getGitCommitDate();
	}
	await fs.promises.writeFile(path.join(outDirPath, 'date'), buildDate, 'utf8');

	console.log(`[bundle:${target}] ${SRC_DIR} → ${outDir}`);
	const start = Date.now();
	let previous = start;
	function report(stage: string) {
		const now = Date.now();
		console.log(`[bundle:${target}] ${stage}: ${now - previous}ms`);
		previous = now;
	}

	const nlsCollector = createNLSCollector();
	const sourceMaps = !process.env['VSCODE_NO_SOURCEMAP'];
	const localization = nlsPlugin({ baseDir: path.join(REPO_ROOT, SRC_DIR), collector: nlsCollector }, sourceMaps);

	// Get entry points based on target
	const allEntryPoints = getEntryPointsForTarget(target);
	const bootstrapEntryPoints = getBootstrapEntryPointsForTarget(target);
	const bundleCssEntryPoints = getCssBundleEntryPointsForTarget(target);

	// Collect all build results (with write: false)
	const buildResults: { outputFiles?: Pick<esbuild.OutputFile, 'path' | 'contents' | 'text'>[]; metafile?: esbuild.Metafile }[] = [];

	// Create the file content mapper plugin (injects product config, builtin extensions)
	const contentMapperPlugin = fileContentMapperPlugin(target, version, commit, buildDate);

	// Bundle each entry point directly from TypeScript source
	const bundleEntries = async (entries: string[], bundleCss: boolean) => {
		const { build } = await import('esbuild');
		const plugins: esbuild.Plugin[] = bundleCss ? [] : [cssExternalPlugin()];
		if (mobile) {
			plugins.push(mobilePlugin(REPO_ROOT));
		}
		// Add content mapper plugin to inject product config and builtin extensions
		plugins.push(contentMapperPlugin);
		plugins.unshift(localization);

		return build({
			...getBundleOptions(doMinify, 'neutral', sourceMaps),
			...(mobile ? { absWorkingDir: REPO_ROOT, metafile: true } : {}),
			entryPoints: entries.map(entry => ({ in: path.join(REPO_ROOT, SRC_DIR, `${entry}.ts`), out: entry })),
			outdir: outDirPath,
			loader: bundleAssetLoaders,
			assetNames: 'media/[name]',
			plugins,
		});
	};
	const scripts = (entries: string[], target: 'node' | 'browser', plugins: Bun.BunPlugin[] = []) => {
		const root = path.join(REPO_ROOT, SRC_DIR);
		return compileLocalizedScripts(outDirPath, sourceMaps, {
			root, target, minify: doMinify,
			entrypoints: entries.map(entry => path.join(root, `${entry}.ts`)),
			plugins: [localization, ...plugins, contentMapperPlugin],
		});
	};
	if (mobile) {
		for (const entryPoint of allEntryPoints) {
			buildResults.push(await bundleEntries([entryPoint], bundleCssEntryPoints.has(entryPoint)));
		}
	} else {
		// Share parsing across entry points with the same loaders, without splitting chunks.
		const groups = Map.groupBy(allEntryPoints, entry => bundleCssEntryPoints.has(entry) ? 'css'
			: /\/(node|electron-utility)\//.test(entry) ? 'node' : 'browser');
		buildResults.push(...await Promise.all([...groups].map(async ([kind, entries]) => kind === 'css'
			? bundleEntries(entries, true)
			: { outputFiles: await scripts(entries, kind) })));
	}

	const { early, localized } = Object.groupBy(bootstrapEntryPoints, entry =>
		entry === 'main' || entry === 'bootstrap-fork' ? 'early' : 'localized');
	if (early) {
		await compileEarlyBootstraps(early.map(entry => path.join(REPO_ROOT, SRC_DIR, `${entry}.ts`)), outDirPath, doMinify, sourceMaps, sourceMapBaseUrl);
	}

	if (localized) {
		buildResults.push({ outputFiles: await scripts(localized, 'node', [inlineMinimistPlugin()]) });
	}

	report('entry points');

	const { indexMap } = await finalizeNLS(nlsCollector, outDirPath, mobile ? undefined : [path.join(REPO_ROOT, 'out-build')]);
	report('localization metadata');

	// Post-process and write all output files
	const mangleStats: { file: string; result: ConvertPrivateFieldsResult }[] = [];
	// Map from JS file path to pre-mangle content + edits, for source map adjustment
	const mangleEdits = new Map<string, { preMangleCode: string; edits: readonly import('./private-to-property.ts').TextEdit[] }>();
	// Map from JS file path to pre-NLS content + edits, for source map adjustment
	const nlsEdits = new Map<string, { preNLSCode: string; edits: readonly import('./private-to-property.ts').TextEdit[] }>();
	// Adjust maps only after collecting all NLS and private field edits.
	const deferredMaps: { path: string; text: string; contents: Uint8Array }[] = [];
	const syntaxErrors: string[] = [];
	const parser = new Transpiler({ loader: 'js' });
	for (const result of buildResults) {
		if (!result.outputFiles) {
			continue;
		}

		for (const file of result.outputFiles) {
			await fs.promises.mkdir(path.dirname(file.path), { recursive: true });

			if (file.path.endsWith('.js') || file.path.endsWith('.css')) {
				let content = file.text;

				// Convert private fields before NLS so edit offsets match the original bundle.
				// Skip extension host bundles - they expose API surface to extensions
				// where true encapsulation matters more than the perf gain.
				if (file.path.endsWith('.js') && doMinify && !isExtensionHostBundle(file.path)) {
					const preMangleCode = content;
					const mangleResult = convertPrivateFields(content, file.path);
					content = mangleResult.code;
					if (mangleResult.editCount > 0) {
						mangleStats.push({ file: path.relative(outDirPath, file.path), result: mangleResult });
						mangleEdits.set(file.path, { preMangleCode, edits: mangleResult.edits });
					}
				}

				// Apply NLS post-processing if enabled (JS only)
				if (file.path.endsWith('.js') && indexMap.size > 0) {
					const preNLSCode = content;
					const nlsResult = postProcessNLS(content, indexMap, false);
					content = nlsResult.code;
					if (nlsResult.edits.length > 0) {
						nlsEdits.set(file.path, { preNLSCode, edits: nlsResult.edits });
					}
				}

				// Rewrite sourceMappingURL to CDN URL if configured
				content = rewriteSourceMappingURL(content, path.relative(outDirPath, file.path), sourceMapBaseUrl);

				// Check the edited ESM in memory. Only diagnostics are needed.
				if (mangleEdits.has(file.path) || nlsEdits.has(file.path)) {
					const relative = path.relative(outDirPath, file.path);
					try {
						// Enforce module syntax even when tree shaking removed all imports and exports.
						parser.scan(`${content}\nexport {};`);
					} catch (error) {
						for (const diagnostic of error instanceof AggregateError ? error.errors : [error]) {
							const position = diagnostic instanceof BuildMessage && diagnostic.position;
							const location = position ? `:${position.line}:${position.column}` : '';
							syntaxErrors.push(`${relative}${location}: ${diagnostic}`);
						}
					}
				}
				await fs.promises.writeFile(file.path, content);
			} else if (file.path.endsWith('.map')) {
				// Defer .map processing until all .js files have been handled
				deferredMaps.push({ path: file.path, text: file.text, contents: file.contents });
			} else {
				// Write other files (assets, etc.) as-is
				await fs.promises.writeFile(file.path, file.contents);
			}
		}
	}

	if (syntaxErrors.length) {
		throw new Error(`[bundle] Syntax errors in post-processed JS files:\n${syntaxErrors.sort().join('\n')}`);
	}

	report('post-processing');

	// Second pass: process deferred .map files now that all mangle/NLS edits
	// have been collected from .js processing above.
	for (const mapFile of deferredMaps) {
		const jsPath = mapFile.path.replace(/\.map$/, '');
		const mangle = mangleEdits.get(jsPath);
		const nls = nlsEdits.get(jsPath);

		if (mangle || nls) {
			let mapJson = JSON.parse(mapFile.text);
			if (mangle) {
				mapJson = adjustSourceMap(mapJson, mangle.preMangleCode, mangle.edits);
			}
			if (nls) {
				mapJson = adjustSourceMap(mapJson, nls.preNLSCode, nls.edits);
			}
			await fs.promises.writeFile(mapFile.path, JSON.stringify(mapJson));
		} else {
			await fs.promises.writeFile(mapFile.path, mapFile.contents);
		}
	}

	if (deferredMaps.length) {
		report('source maps');
	}

	if (doMinify && target === 'desktop') {
		const file = path.join(outDirPath, `${desktopWorkbenchEntryPoint}.js`);
		const readSourceMap = sourceMaps ? () => fs.readFileSync(`${file}.map`, 'utf8') : undefined;
		assertOneByteStartupBundle(file, await fs.promises.readFile(file, 'utf8'), readSourceMap);
	}

	// Log mangle-privates stats
	if (mangleStats.length > 0) {
		let totalClasses = 0, totalFields = 0, totalEdits = 0, totalElapsed = 0;
		for (const { file, result } of mangleStats) {
			console.log(`[mangle-privates] ${file}: ${result.classCount} classes, ${result.fieldCount} fields, ${result.editCount} edits, ${result.elapsed}ms`);
			totalClasses += result.classCount;
			totalFields += result.fieldCount;
			totalEdits += result.editCount;
			totalElapsed += result.elapsed;
		}
		console.log(`[mangle-privates] Total: ${totalClasses} classes, ${totalFields} fields, ${totalEdits} edits, ${totalElapsed}ms`);
	}

	// Copy resources (curated per-target patterns for production)
	await copyResources(path.join(REPO_ROOT, SRC_DIR), outDirPath, target, doMinify, sourceMapBaseUrl);

	// Compile standalone TypeScript files (like Electron preload scripts) that cannot be bundled
	await compileStandaloneFiles(path.join(REPO_ROOT, SRC_DIR), outDirPath, target, doMinify, sourceMapBaseUrl);

	// Finish emitted assets and copied resources before packaging computes integrity data.
	await optimizeSvgFiles(outDirPath, doMinify);

	if (mobile) {
		await copyMobileLibraries(REPO_ROOT);
		const inputs = new Set(buildResults.flatMap(result => Object.keys(result.metafile?.inputs ?? {})));
		if (!commit) {
			throw new Error('Mobile requires a Git revision to identify the build.');
		}
		await writeMobileManifest(REPO_ROOT, { commit, version, date: buildDate, quality: mobileQuality(quality, process.env['VSCODE_QUALITY']) }, inputs);
	}

	report('validation and assets');
	console.log(`[bundle:${target}] Done in ${Date.now() - start}ms (${allEntryPoints.length + bootstrapEntryPoints.length} bundles)`);
}

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
	minify: { type: 'boolean' },
	'source-map-base-url': { type: 'string' },
	help: { type: 'boolean' }
} });
const [target = 'desktop'] = positionals;
if (values.help) {
	console.log('bun run bundle [desktop|server|server-web|web] [--minify] [--source-map-base-url <url>]');
} else if (target === 'mobile' && process.argv.length === 3) {
	await bundleMobile();
} else if (positionals.length <= 1 && isBundleTarget(target)) {
	const minify = !!values.minify;
	await bundleToOutput(target, bundleDirectory(target, minify), minify, values['source-map-base-url']);
} else {
	throw new Error('Expected one bundle target. Use bun run bundle --help or bun run bundle mobile.');
}
