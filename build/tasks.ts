/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { EventEmitter } from 'events';
EventEmitter.defaultMaxListeners = 100;

import './tasks.cli.ts';
import './tasks.hygiene.ts';
import './tasks.reh.ts';
import './tasks.scan.ts';
import './tasks.vscode.ts';
import './tasks.vscode.linux.ts';
import './tasks.vscode.web.ts';
import './tasks.vscode.win32.ts';
import { monacoTypecheckTask } from './tasks.editor.ts';
import { compileExtensionMediaTask, compileExtensionsTask, watchExtensionsTask } from './tasks.extensions.ts';
import * as compilation from './lib/compilation.ts';
import * as task from './lib/task.ts';
import { compileClient } from './next/compile.ts';
import { runEsbuildTranspile } from './lib/esbuild.ts';

// Extension point names
task.task(compilation.compileExtensionPointNamesTask);

// API proposal names
task.task(compilation.checkApiProposalNamesTask);
task.task(compilation.compileApiProposalNamesTask);
task.task(compilation.watchApiProposalNamesTask);

// Client Transpile
const transpileClientTask = task.series(
	compilation.copyCodiconsTask,
	task.define('esbuild-out-build', () => runEsbuildTranspile('out', false))
);
task.task('transpile-client-esbuild', transpileClientTask);
task.task('transpile-client', transpileClientTask);

// Fast compile for development time
const compileClientTask = task.define('compile-client', compileClient);
task.task(compileClientTask);

const watchClientTask = task.define(
	'watch-client',
	task.parallel(
		compilation.watchTypeCheckTask,
		compilation.watchApiProposalNamesTask,
		compilation.watchExtensionPointNamesTask,
		compilation.watchCodiconsTask
	)
);
task.task(watchClientTask);

// All
const _compileTask = task.define('compile', task.parallel(monacoTypecheckTask, compileClientTask, compileExtensionsTask, compileExtensionMediaTask));
task.task(_compileTask);

task.task(task.define('watch', task.parallel(watchClientTask, watchExtensionsTask)));

// Default
task.task('default', _compileTask);

if (import.meta.main) {
	const args = process.argv.slice(2);
	if (args.includes('--list')) {
		console.log([...task.names()].sort().join('\n'));
	} else {
		const firstOption = args.findIndex(arg => arg.startsWith('-'));
		const names = firstOption < 0 ? args : args.slice(0, firstOption);
		await task.run(names.length ? names : ['default']);
	}
}
