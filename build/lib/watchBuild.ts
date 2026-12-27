/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { statSync, watch } from 'node:fs';
import path from 'node:path';

export async function watchBuild(directory: string, build: (changes: string[]) => Promise<void>, accepts: (file: string) => boolean = () => true): Promise<void> {
	const pending = new Set<string>();
	let running = false;
	let timer: NodeJS.Timeout | undefined;

	async function run() {
		running = true;
		const changes = [...pending];
		pending.clear();
		try {
			await build(changes);
		} catch (error) {
			console.error(error);
		} finally {
			running = false;
			if (pending.size) {
				schedule();
			}
		}
	}

	function schedule() {
		clearTimeout(timer);
		timer = setTimeout(run, 200);
	}

	const { promise, reject } = Promise.withResolvers<void>();
	const root = path.resolve(directory);
	const client = root === path.resolve('src');
	const watcher = watch(root, { recursive: true }, (_, name) => {
		if (!name || name.endsWith('.tsbuildinfo')) {
			return;
		}
		const parts = name.split(path.sep);
		if (parts.includes('node_modules') || (client && ['cli', 'extensions', 'resources'].includes(parts[0]))) {
			return;
		}
		const file = path.join(root, name);
		if (accepts(file) && !statSync(file, { throwIfNoEntry: false })?.isDirectory()) {
			pending.add(file);
			if (!running) {
				schedule();
			}
		}
	});
	watcher.on('error', reject);
	void run();
	try {
		await promise;
	} finally {
		clearTimeout(timer);
		watcher.close();
	}
}
