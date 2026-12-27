/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import ansiColors from 'ansi-colors';
import { spawn } from 'bun';
import fancyLog from 'fancy-log';
import * as path from 'path';

const root = path.dirname(path.dirname(import.meta.dirname));
const ansiRegex = /[\u001b\u009b][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
const timestampRegex = /^\[\d{2}:\d{2}:\d{2}\]\s*/;

export async function spawnTsgo(projectPath: string, config: { taskName: string; noEmit?: boolean; quiet?: boolean }): Promise<void> {
	const start = Date.now();
	const args = config.noEmit
		? ['check', '--no-script', '--no-pretty', '--project', projectPath, '--incremental']
		: [path.resolve(require.resolve('@typescript/native/package.json'), '../bin/tsc'), '--project', projectPath, '--pretty', 'false', '--incremental', '--sourceMap', '--inlineSources'];
	const child = spawn([process.execPath, ...args], { cwd: root, stderr: 'pipe' });
	const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const lines = `${stdout}\n${stderr}`.split(/\r?\n/)
		.map(line => line.replace(ansiRegex, '').trim().replace(timestampRegex, ''))
		.filter(line => line && !line.startsWith('✓ No type errors'));

	if (!config.quiet || code !== 0 || lines.length) {
		fancyLog(`${ansiColors.green(config.taskName)} ${path.relative(root, projectPath)}: ${Date.now() - start}ms`);
		for (const line of lines) {
			fancyLog(line);
		}
	}
	if (code !== 0) {
		throw new Error(`${config.noEmit ? 'bun check' : 'tsgo'} exited with code ${code} for ${projectPath}`);
	}
}
