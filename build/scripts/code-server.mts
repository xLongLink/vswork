/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { startServer } from './startServer.mts';
import minimist from 'minimist';
import path from 'node:path';
import open from 'open';

const entryPoint = path.join(import.meta.dirname, '../../out/server-main.js');

function main() {

	const args = minimist(process.argv.slice(2), {
		boolean: [
			'help',
			'launch'
		]
	});

	if (args.help) {
		console.log(
			'./build/scripts/code-server.sh|bat [options]\n' +
			' --launch              Opens a browser'
		);
		startServer(entryPoint, ['--help']);
		return;
	}

	process.env.VSCODE_SERVER_PORT = '9888';

	const serverArgs = process.argv.slice(2).filter(v => v !== '--launch');
	startServer(entryPoint, serverArgs, args.launch ? address => open(address) : undefined);
}

main();
