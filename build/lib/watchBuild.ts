/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'node:path';
import { watch } from 'chokidar';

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
	const watcher = watch(root, {
		ignoreInitial: true,
		ignored: file => path.basename(file) === 'node_modules' || file.endsWith('.tsbuildinfo')
			|| (root === path.resolve('src') && ['cli', 'extensions', 'resources'].includes(path.relative(root, file).split(path.sep)[0]))
	});
	watcher.on('error', reject);
	watcher.once('ready', () => {
		watcher.on('all', (event, file) => {
			if (event !== 'addDir' && event !== 'unlinkDir' && accepts(file)) {
				pending.add(file);
				if (!running) {
					schedule();
				}
			}
		});
		void run();
	});
	try {
		await promise;
	} finally {
		clearTimeout(timer);
		await watcher.close();
	}
}
