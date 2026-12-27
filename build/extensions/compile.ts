/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import fancyLog from 'fancy-log';
import ts from 'typescript';
import { BuildLifecycle } from '../lib/buildEvents.ts';
import { buildExtensionMedia } from '../lib/extensionMedia.ts';
import { extensionProjectName, extensionProjects } from '../lib/extensionProjects.ts';
import { copyCodicons } from '../lib/prepareClient.ts';
import { createTransform } from '../lib/tsb/esbuild.ts';
import { readTsConfig } from '../lib/tsconfigUtils.ts';
import { spawnTsgo } from '../lib/tsgo.ts';
import { watchBuild } from '../lib/watchBuild.ts';
import { mapWithConcurrency } from '../client/transpile.ts';

const lifecycle = new BuildLifecycle(
	() => fancyLog('Starting compilation'),
	() => fancyLog('Finished compilation'),
);

const typescript = /\.[cm]?ts$/;

async function transpile(config: ts.ParsedCommandLine, project: string, source: string, out: string) {
	const transform = createTransform(config.options, true);
	config.options.configFilePath = project;
	const files = config.fileNames.filter(file => typescript.test(file) && !/\.d\.[cm]?ts$/.test(file) && !file.includes('/node_modules/'));
	await mapWithConcurrency(files, 8, async file => {
		const [output] = ts.getOutputFileNames(config, file, true);
		const destination = config.options.outDir ? output : path.join(out, path.relative(source, output));
		const result = await transform(path.normalize(file), await fs.readFile(file));
		await fs.mkdir(path.dirname(destination), { recursive: true });
		await fs.writeFile(destination, result.code);
	});
}

export async function buildExtension(project: string, mode: 'transpile' | 'compile' | 'watch'): Promise<void> {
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
	const compile = () => spawnTsgo(project, { taskName: 'extensions' });
	if (mode !== 'watch') {
		await resources();
		return mode === 'transpile' ? transpile(config, project, source, out) : compile();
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
			await compile();
			finish();
		} catch (error) {
			finish(true);
			throw error;
		}
	});
}

export async function buildExtensions(mode: 'transpile' | 'compile' | 'watch', names: string[] = []) {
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
