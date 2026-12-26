/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export function startServer(entryPoint: string, args: string[], onAddress?: (address: string) => void) {
	const child = spawn(process.execPath, [entryPoint, ...args], { stdio: ['inherit', onAddress ? 'pipe' : 'inherit', 'inherit'] });
	if (onAddress && child.stdout) {
		child.stdout.pipe(process.stdout);
		const lines = createInterface({ input: child.stdout });
		lines.on('line', line => {
			const match = /Web UI available at (.*)/.exec(line);
			if (match) {
				lines.close();
				child.stdout?.resume();
				onAddress(match[1]);
			}
		});
	}

	child.on('exit', code => process.exit(code ?? 1));
	process.on('exit', () => child.kill());
	process.on('SIGINT', () => process.exit(130));
	process.on('SIGTERM', () => process.exit(143));
}
