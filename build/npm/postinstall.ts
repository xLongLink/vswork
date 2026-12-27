/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import path from 'path';
import * as os from 'os';
import * as child_process from 'child_process';
import { createHash } from 'node:crypto';
import { separateRoots, distroRoots } from './dirs.ts';
import { ensureElectronTypes } from './electronTypes.ts';
import { finishCloudSandbox } from './cloudSandbox.ts';
import { getNativeBuildEnv, headerOverlayDir, nodeGypPath, readNativeBuildConfig } from './nativeBuildEnv.ts';
import { getMinimumNodeVersion, getPinnedBunVersion } from '../lib/toolchain.ts';

const root = fs.realpathSync.native(path.dirname(path.dirname(import.meta.dirname)));

function log(dir: string, message: string) {
	if (process.stdout.isTTY) {
		console.log(`\x1b[34m[${dir}]\x1b[0m`, message);
	} else {
		console.log(`[${dir}]`, message);
	}
}

/**
 * Runs `command` and throws if it fails. It throws instead of exiting, so that the postinstall
 * waits for the installs that run next to it (see `main`) before it reports the failure.
 */
function run(command: string, args: string[], opts: child_process.SpawnSyncOptions) {
	log(opts.cwd as string || '.', '$ ' + command + ' ' + args.join(' '));

	const result = child_process.spawnSync(command, args, opts);

	if (result.error) {
		throw new Error(`Failed to spawn ${command}: ${result.error}`);
	} else if (result.status !== 0) {
		throw new Error(`${command} exited with ${result.status !== null ? `code ${result.status}` : `signal ${result.signal}`}`);
	}
}

function spawnAsync(command: string, args: string[], opts: child_process.SpawnOptions): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = child_process.spawn(command, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
		let output = '';
		child.stdout?.on('data', (data: Buffer) => { output += data.toString(); });
		child.stderr?.on('data', (data: Buffer) => { output += data.toString(); });
		child.on('error', reject);
		child.on('close', (code) => {
			if (code !== 0) {
				reject(new Error(`Process exited with code: ${code}\n${output}`));
			} else {
				resolve(output);
			}
		});
	});
}

async function bunInstallAsync(dir: string, env: NodeJS.ProcessEnv): Promise<void> {
	if (process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_NAME'] && (dir === 'build/runtimes' || dir === '.build/distro/npm/remote')) {
		const syncOpts: child_process.SpawnSyncOptions = {
			env,
			cwd: root,
			stdio: 'inherit',
			shell: true,
		};
		const userinfo = os.userInfo();
		const bunVersion = getPinnedBunVersion(root);
		if (!bunVersion) {
			throw new Error('The root package.json must pin bun in its packageManager field.');
		}
		const storeDir = '/root/vscode/.build/bun-store-container';
		const buildServer = dir === 'build/runtimes' ? ' && bun /root/vscode/build/npm/postinstall.ts --server-native' : '';
		const containerPlatform = process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_PLATFORM'];
		log(dir, `Installing dependencies inside container ${process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_NAME']}...`);

		run('sudo', [
			'docker', 'run',
			...(containerPlatform ? ['--platform', containerPlatform] : []),
			'-e', 'GITHUB_TOKEN',
			'-v', `${process.env['VSCODE_HOST_MOUNT']}:/root/vscode`,
			'-v', `${process.env['VSCODE_HOST_MOUNT']}/.build/.gitconfig-distro:/root/.gitconfig`,
			'-v', `${process.env['VSCODE_NPMRC_PATH']}:/root/.npmrc`,
			'-w', path.resolve('/root/vscode', dir),
			process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_NAME'],
			'sh', '-c', `\"chown -R root:root ${path.resolve('/root/vscode', dir)} && export PATH="/root/vscode/.build/nodejs-musl/usr/local/bin:$PATH" && npm i -g node-gyp-build bun@${bunVersion} && bun install --frozen-lockfile --cache-dir ${storeDir}${buildServer}\"`
		], syncOpts);
		run('sudo', ['chown', '-R', `${userinfo.uid}:${userinfo.gid}`, `${path.resolve(root, dir)}`], syncOpts);
		if (fs.existsSync(path.join(root, '.build', 'bun-store-container'))) {
			run('sudo', ['chown', '-R', `${userinfo.uid}:${userinfo.gid}`, path.join(root, '.build', 'bun-store-container')], syncOpts);
		}
	} else {
		log(dir, 'Installing dependencies...');
		const output = await spawnAsync('bun', ['install', '--frozen-lockfile'], { env, cwd: path.join(root, dir) });
		if (output.trim()) {
			for (const line of output.trim().split('\n')) {
				log(dir, line);
			}
		}
		if (dir === 'build/runtimes') {
			await buildNativeModules(path.join(root, dir), env);
		}
	}
}

/**
 * Applies native module build variables (`undefined` removes a variable).
 */
function applyEnv(env: NodeJS.ProcessEnv, values: Record<string, string | undefined>): NodeJS.ProcessEnv {
	for (const [key, value] of Object.entries(values)) {
		if (value === undefined) {
			delete env[key];
		} else {
			env[key] = value;
		}
	}
	return env;
}

function getRemoteEnv(): NodeJS.ProcessEnv {
	return applyEnv({ ...process.env }, {
		CC: process.env.VSCODE_REMOTE_CC || undefined,
		CXX: process.env.VSCODE_REMOTE_CXX || undefined,
		CFLAGS: undefined,
		CXXFLAGS: process.env.VSCODE_REMOTE_CXXFLAGS || undefined,
		LDFLAGS: process.env.VSCODE_REMOTE_LDFLAGS || undefined,
	});
}

async function runWithConcurrency(tasks: (() => Promise<void>)[], concurrency: number): Promise<void> {
	const errors: unknown[] = [];
	let index = 0;

	async function worker() {
		while (index < tasks.length) {
			const i = index++;
			try {
				await tasks[i]();
			} catch (err) {
				errors.push(err);
			}
		}
	}

	await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));

	if (errors.length > 0) {
		for (const err of errors.slice(1)) {
			console.error(err);
		}
		throw errors[0];
	}
}

function nativeOutputs(release: string): [string, number][] {
	const files = fs.globSync(['*.node', 'spawn-helper', 'conpty/*.dll', 'conpty/*.exe'], { cwd: release }).sort();
	return files.map(file => [file, fs.statSync(path.join(release, file)).size]);
}

async function buildNativeModules(dir: string, env: NodeJS.ProcessEnv) {
	const nativeBuild = readNativeBuildConfig(dir);
	if (!nativeBuild?.modules) {
		throw new Error(`Missing nativeBuild.modules in ${dir}/package.json`);
	}
	const modules = path.join(dir, dir === root ? '' : 'server', 'node_modules');
	const nodeGyp = nodeGypPath(root);
	const settings = getNativeBuildEnv(nativeBuild);
	applyEnv(env, settings);
	const inputs = createHash('sha256').update(JSON.stringify([
		settings, process.platform, env.npm_config_arch ?? process.arch,
		env.CC, env.CXX, env.CFLAGS, env.CXXFLAGS, env.LDFLAGS, env.npm_config_nodedir,
		JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).devDependencies?.['node-gyp'],
	]));
	if (nativeBuild.runtime === 'electron') {
		for (const file of fs.globSync('**/*.h', { cwd: headerOverlayDir }).sort()) {
			inputs.update(file).update(fs.readFileSync(path.join(headerOverlayDir, file)));
		}
	}
	for (const name of nativeBuild.modules) {
		if (process.platform !== 'win32' && (name.startsWith('@vscode/windows-') || name === '@vscode/deviceid')) {
			continue;
		}
		if (name === '@vscode/fs-copyfile' && process.platform !== 'darwin') {
			continue;
		}
		const cwd = fs.realpathSync(path.join(modules, name));
		const stamp = path.join(cwd, 'build', '.vswork-target');
		const target = inputs.copy().update(fs.readFileSync(path.join(cwd, 'package.json'))).digest('hex');
		const release = path.join(cwd, 'build', 'Release');
		if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === target + JSON.stringify(nativeOutputs(release))) {
			continue;
		}
		const cache = env.VSWORK_NATIVE_CACHE && path.join(env.VSWORK_NATIVE_CACHE, target);
		if (cache && fs.existsSync(path.join(cache, 'outputs.json'))) {
			const files = nativeOutputs(cache);
			if (files.length && fs.readFileSync(path.join(cache, 'outputs.json'), 'utf8') === JSON.stringify(files)) {
				for (const [file] of files) {
					fs.cpSync(path.join(cache, file), path.join(release, file));
				}
				fs.writeFileSync(stamp, target + JSON.stringify(files));
				log(dir, 'Restored ' + name);
				continue;
			}
		}
		log(dir, 'Building ' + name);
		await spawnAsync(process.execPath, [nodeGyp, 'rebuild', '--jobs=4'], { cwd, env });
		if (name === 'node-pty') {
			await spawnAsync(process.execPath, ['scripts/post-install.js'], { cwd, env });
		}
		const outputs = nativeOutputs(release);
		fs.writeFileSync(stamp, target + JSON.stringify(outputs));
		if (cache && outputs.length) {
			for (const [file] of outputs) {
				fs.cpSync(path.join(release, file), path.join(cache, file));
			}
			fs.writeFileSync(path.join(cache, 'outputs.json'), JSON.stringify(outputs));
		}
	}
}

async function main() {
	if (process.argv[2] === '--server-native') {
		await buildNativeModules(path.join(root, 'build/runtimes'), getRemoteEnv());
		return;
	}
	const pinned = getPinnedBunVersion(root);
	if (pinned && process.env.npm_config_user_agent?.split(' ')[0] !== `bun/${pinned}`) {
		throw new Error(`Run bun install with Bun ${pinned}.`);
	}
	await import('./preinstall.ts');
	await ensureElectronTypes();

	// Older branches, such as release branches, skip their install scripts when
	// node_modules/.postinstall-state matches their inputs. Remove it on every install here, so
	// that switching back to such a branch doesn't skip an install that it needs.
	for (const file of ['.postinstall-state', '.postinstall-state-contents']) {
		fs.rmSync(path.join(root, 'node_modules', file), { force: true });
	}

	const nativeTasks: (() => Promise<void>)[] = [];
	const parallelTasks: (() => Promise<void>)[] = [];
	const cached = new Set(process.env.VSWORK_CACHED_ROOTS?.split(','));

	if (!cached.has('root') && !process.env.VSWORK_SKIP_DESKTOP_NATIVE) {
		nativeTasks.push(() => buildNativeModules(root, { ...process.env }));
	}
	for (const dir of [...separateRoots, ...distroRoots]) {
		if (cached.has(dir === 'build/runtimes' ? 'runtimes' : dir)) {
			continue;
		}
		const install = (env: NodeJS.ProcessEnv) => () => bunInstallAsync(dir, env);

		if (dir === 'build') {
			const env = applyEnv({ ...process.env }, {
				...getNativeBuildEnv(readNativeBuildConfig(path.join(root, dir))),
				npm_config_arch: process.arch,
				npm_config_target: getMinimumNodeVersion(root),
			});
			if (process.env['CC']) { env.CC = 'gcc'; }
			if (process.env['CXX']) { env.CXX = 'g++'; }
			if (process.env['CXXFLAGS']) { env.CXXFLAGS = ''; }
			if (process.env['LDFLAGS']) { env.LDFLAGS = ''; }
			nativeTasks.push(install(env));
		} else if (dir === 'build/runtimes') {
			if (process.env['VSCODE_SKIP_REMOTE_INSTALL'] !== '1') {
				nativeTasks.push(install(getRemoteEnv()));
			}
		} else if (dir === '.build/distro/npm/remote') {
			nativeTasks.push(install(applyEnv(getRemoteEnv(), getNativeBuildEnv(readNativeBuildConfig(path.join(root, 'build/runtimes'))))));
		} else {
			parallelTasks.push(install(applyEnv({ ...process.env }, getNativeBuildEnv())));
		}
	}

	// The native roots install in parallel: each has its own node_modules, and their native modules
	// build with the headers that the preinstall installed before any of them, so their builds don't
	// download headers into node-gyp's shared cache at the same time. Set
	// VSCODE_SEQUENTIAL_NATIVE_INSTALLS to install them one at a time instead. Every install
	// finishes before a failure is reported.
	await runWithConcurrency(nativeTasks, process.env.VSCODE_SEQUENTIAL_NATIVE_INSTALLS ? 1 : nativeTasks.length);
	await runWithConcurrency(parallelTasks, Math.min(os.availableParallelism(), 8));

	// CI generates these after unpacking all three installations on the test runner.
	if (!process.env.VSWORK_CACHED_ROOTS) {
		child_process.execFileSync('bun', [path.join(import.meta.dirname, 'browserLibraries.ts')], { stdio: 'inherit' });
	}
	finishCloudSandbox();
}

main().catch(err => {
	console.error(err);
	process.exit(1);
});
