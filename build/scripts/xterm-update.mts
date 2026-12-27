/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { gt, valid } from '../../src/vs/base/common/semver/semver.js';

const root = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, '..', '..'));

const run = promisify(execFile);

async function latestVersion(name: string): Promise<string> {
	const { stdout } = await run('bun', ['pm', 'view', name, 'versions', '--json'], { cwd: root });
	const versions: unknown = JSON.parse(stdout);
	let latest: string | undefined;
	for (const version of Array.isArray(versions) ? versions : [versions]) {
		if (typeof version === 'string' && valid(version) && (!latest || gt(version, latest))) {
			latest = version;
		}
	}
	if (!latest) {
		throw new Error(`No published versions for ${name}`);
	}
	return `^${latest}`;
}

const projects = await Promise.all(['.', 'build/runtimes/server', 'build/runtimes/web'].map(async dir => {
	const cwd = path.resolve(root, dir);
	const { dependencies }: { dependencies: Record<string, string> } = JSON.parse(await readFile(path.join(cwd, 'package.json'), 'utf8'));
	const names = Object.keys(dependencies).filter(name => /^@xterm\/[\w-]+$/.test(name));
	return { cwd, dependencies, names };
}));

const names = new Set(projects.flatMap(project => project.names));
const versions = new Map(await Promise.all([...names].map(async name => [name, await latestVersion(name)] as const)));
for (const project of projects) {
	const updates = project.names.filter(name => project.dependencies[name] !== versions.get(name)).map(name => `${name}@${versions.get(name)}`);
	if (updates.length) {
		console.log(`${project.cwd}: updating ${updates.join(', ')}`);

		await run('bun', ['add', ...updates], { cwd: project.cwd });
	}
}
