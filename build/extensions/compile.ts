/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import log from '../lib/log.ts';
import ts from 'typescript';
import { BuildLifecycle } from '../lib/buildEvents.ts';
import { buildExtensionMedia } from '../lib/extensionMedia.ts';
import { extensionProjectName, extensionProjects } from '../lib/extensionProjects.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { readTsConfig } from '../lib/tsconfigUtils.ts';
import { runTypeScript } from '../lib/typescript.ts';
import { watchBuild } from '../lib/watchBuild.ts';
import { mapWithConcurrency } from '../client/transpile.ts';

const lifecycle = new BuildLifecycle(
	() => log('Starting compilation'),
	() => log('Finished compilation'),
);

const typescript = /\.[cm]?ts$/;
type BuildMode = 'transpile' | 'compile' | 'watch';

function bundleFormat(options: ts.CompilerOptions, files: string[]) {
	if (options.declaration || options.composite || !files.every(file => file.endsWith('.ts'))) {
		return undefined;
	}
	if (options.module === ts.ModuleKind.ESNext) {
		return 'esm';
	}
	if (options.module !== ts.ModuleKind.Node16 && options.module !== ts.ModuleKind.NodeNext) {
		return undefined;
	}
	const formats = new Set(files.map(file => ts.getImpliedNodeFormatForFile(file, undefined, ts.sys, options)));
	if (formats.size !== 1) {
		return undefined;
	}
	return formats.has(ts.ModuleKind.CommonJS) ? 'cjs' : formats.has(ts.ModuleKind.ESNext) ? 'esm' : undefined;
}

async function emit(config: ts.ParsedCommandLine, project: string, source: string, out: string, mode: BuildMode) {
	const check = mode !== 'transpile';
	if (mode === 'watch' && config.options.module !== ts.ModuleKind.CommonJS) {
		config = readTsConfig(project);
	}
	const files = config.fileNames.filter(file => typescript.test(file) && !/\.d\.[cm]?ts$/.test(file) && !file.includes('/node_modules/'));
	const { rootDir } = config.options;
	const format = bundleFormat(config.options, files);
	if (format && rootDir) {
		if (check) {
			await runTypeScript(project, 'extensions');
		}
		if (files.length) {
			await Bun.build({
				root: rootDir,
				outdir: out,
				entrypoints: files,
				tsconfig: project,
				target: 'node',
				format,
				// Bun otherwise embeds the absolute source path in the generated module.
				define: format === 'cjs'
					? { __dirname: 'module.path', __filename: 'module.filename' }
					: { __dirname: 'import.meta.dirname', __filename: 'import.meta.filename' },
				external: ['*'],
				sourcemap: check ? 'linked' : 'inline',
			});
		}
		return;
	}
	if (check) {
		return runTypeScript(project, 'extensions', { emit: true });
	}
	const { createTransform } = await import('../lib/tsb/esbuild.ts');
	const transform = createTransform(config.options);
	config.options.configFilePath = project;
	await mapWithConcurrency(files, 8, async file => {
		const [output] = ts.getOutputFileNames(config, file, true);
		const destination = config.options.outDir ? output : path.join(out, path.relative(source, output));
		const result = await transform(path.normalize(file), await fs.readFile(file));
		await fs.mkdir(path.dirname(destination), { recursive: true });
		await fs.writeFile(destination, result.code);
	});
}

export async function buildExtension(project: string, mode: BuildMode): Promise<void> {
	const config = readTsConfig(project, { sourceMap: true, inlineSources: false });
	const base = path.dirname(project);
	const source = path.join(base, 'src');
	const out = config.options.outDir ?? path.join(base, 'out');
	await fs.rm(out, { recursive: true, force: true, maxRetries: 5 });
	await fs.rm(project.replace(/\.json$/, '.tsbuildinfo'), { force: true });

	const resources = () => fs.cp(source, out, {
		recursive: true,
		dereference: true,
		filter: file => !typescript.test(file)
	});
	if (mode !== 'watch') {
		await resources();
		return emit(config, project, source, out, mode);
	}

	return watchBuild(source, async changes => {
		const finish = lifecycle.start();
		try {
			if (!changes.length) {
				await resources();
			}
			for (const file of changes) {
				const relative = path.relative(source, file);
				if (!relative || relative.startsWith('..' + path.sep) || typescript.test(relative)) {
					continue;
				}
				const target = path.join(out, relative);
				if (!statSync(file, { throwIfNoEntry: false })) {
					await fs.rm(target, { recursive: true, force: true });
				} else {
					await fs.mkdir(path.dirname(target), { recursive: true });
					await fs.copyFile(file, target);
				}
			}
			await emit(config, project, source, out, mode);
			finish();
		} catch (error) {
			finish(true);
			throw error;
		}
	});
}

export async function buildExtensions(mode: BuildMode, names: string[] = []) {
	const projects = names.length ? [...new Set(names)].map(name => {
		const project = extensionProjects.find(file => extensionProjectName(file) === name);
		if (!project) {
			throw new Error(`Unknown extension project: ${name}`);
		}
		return project;
	}) : extensionProjects;
	await Promise.all([
		buildExtensionMedia(mode === 'watch'),
		...projects.map(project => buildExtension(path.resolve(project), mode))
	]);
}

if (import.meta.main) {
	const mode = process.argv[2];
	if (mode !== 'transpile' && mode !== 'watch' && mode !== 'compile') {
		throw new Error('Expected transpile, watch or compile');
	}
	if (mode === 'compile') {
		copyCodicons();
	}
	buildExtensions(mode, process.argv.slice(3)).catch(error => {
		console.error(error);
		process.exit(1);
	});
}
