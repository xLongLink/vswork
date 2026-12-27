/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { through } from './streams.ts';
import duplexer from 'duplexer';
import fs from 'fs';
import { bom, sourcemaps } from './gulp/facade.ts';
import path from 'path';
import { watchClient, watchProposals, watchExtensionPoints, watchCodicons } from '../next/watchClient.ts';
import * as nls from './nls.ts';
import { createReporter } from './reporter.ts';
import * as util from './util.ts';
import File from 'vinyl';
import * as task from './gulp/task.ts';
import ts from 'typescript';
import * as tsb from './tsb/index.ts';
import { checkApiProposalNames, writeApiProposalNames } from './apiProposalNames.ts';
import { writeExtensionPointNames } from './extractExtensionPoints.ts';
import { copyCodicons } from './prepareClient.ts';


const reporter = createReporter();

function getTypeScriptCompilerOptions(src: string): ts.CompilerOptions {
	const rootDir = path.join(import.meta.dirname, `../../${src}`);
	const options: ts.CompilerOptions = {};
	options.verbose = false;
	options.sourceMap = true;
	if (process.env['VSCODE_NO_SOURCEMAP']) { // To be used by developers in a hurry
		options.sourceMap = false;
	}
	options.rootDir = rootDir;
	options.baseUrl = rootDir;
	options.sourceRoot = util.toFileUri(rootDir);
	options.newLine = /\r\n/.test(fs.readFileSync(import.meta.filename, 'utf8')) ? 0 : 1;
	return options;
}

export function createEditorCompile(src: string) {
	const projectPath = path.join(import.meta.dirname, '../../', src, 'tsconfig.json');
	const overrideOptions = { ...getTypeScriptCompilerOptions(src), inlineSources: true };
	const compilation = tsb.create(projectPath, overrideOptions, err => reporter(err));

	function pipeline(token?: util.ICancellationToken) {

		const tsFilter = util.filter(data => /\.ts$/.test(data.path));
		const isUtf8Test = (f: File) => /(\/|\\)test(\/|\\).*utf8/.test(f.path);
		const noDeclarationsFilter = util.filter(data => !(/\.d\.ts$/.test(data.path)));

		const input = through();
		const output = input
			.pipe(util.$if(isUtf8Test, bom())) // this is required to preserve BOM in test files that loose it otherwise
			.pipe(tsFilter)
			.pipe(util.loadSourcemaps())
			.pipe(compilation(token))
			.pipe(noDeclarationsFilter)
			.pipe(nls.nls({ preserveEnglish: true }))
			.pipe(noDeclarationsFilter.restore)
			.pipe(sourcemaps.write('.', {
				addComment: false,
				includeContent: true,
				sourceRoot: overrideOptions.sourceRoot
			}))
			.pipe(tsFilter.restore)
			.pipe(reporter.end(true));

		return duplexer(input, output);
	}
	return pipeline;
}

export const watchTypeCheckTask = task.define('watch-typecheck-src', watchClient);

export const checkApiProposalNamesTask = task.define('check-api-proposal-names', async () => {
	checkApiProposalNames(process.cwd());
});

export const compileApiProposalNamesTask = task.define('compile-api-proposal-names', async () => {
	writeApiProposalNames();
});

export const compileExtensionPointNamesTask = task.define('compile-extension-point-names', async () => {
	writeExtensionPointNames();
});

export const watchExtensionPointNamesTask = task.define('watch-extension-point-names', watchExtensionPoints);
export const watchApiProposalNamesTask = task.define('watch-api-proposal-names', watchProposals);

export const copyCodiconsTask = task.define('copy-codicons', async () => {
	copyCodicons();
});
task.task(copyCodiconsTask);

export const watchCodiconsTask = task.define('watch-codicons', watchCodicons);
task.task(watchCodiconsTask);
