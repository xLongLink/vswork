/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { createHash } from 'node:crypto';
import * as os from 'os';
import path from 'path';

import { $ } from 'bun';

import packageJson from '../../package.json' with { type: 'json' };
import { getPinnedBunVersion } from '../lib/toolchain.ts';
import { buildBrowserLibraries } from './browserLibraries.ts';
import { finishCloudSandbox } from './cloudSandbox.ts';
import { getNativeBuildEnv, headerOverlayDir, nodeGypArgs, readNativeBuildConfig } from './nativeBuildEnv.ts';
import { installHeaders } from './preinstall.ts';

const root = fs.realpathSync.native(path.dirname(path.dirname(import.meta.dirname)));

function log(dir: string, message: string) {
    if (process.stdout.isTTY) {
        console.log(`\x1b[34m[${dir}]\x1b[0m`, message);
    } else {
        console.log(`[${dir}]`, message);
    }
}

async function runBun(args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
    const result = await $`${process.execPath} ${args} 2>&1`.cwd(cwd).env(env).quiet().nothrow();
    if (result.exitCode !== 0) {
        throw new Error(`bun ${args.join(' ')} exited with code ${result.exitCode}\n${result.text()}`);
    }
    return result.text();
}

async function bunInstallAsync(dir: string, env: NodeJS.ProcessEnv): Promise<void> {
    const container = process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_NAME'];
    if (container && dir === 'build/runtimes') {
        const { bunImage } = await import('../docker/bunImage.ts');
        const sudo = (args: string[]) => $`sudo ${args}`.cwd(root).env(env);
        const userinfo = os.userInfo();
        const storeDir = '/root/vscode/.build/bun-store-container';
        const containerPlatform = process.env['VSCODE_REMOTE_DEPENDENCIES_CONTAINER_PLATFORM'];
        const platform = containerPlatform ? ['--platform', containerPlatform] : [];
        log(dir, `Installing dependencies inside container ${container}...`);
        const image = await bunImage(container, platform, true);

        await sudo([
            'docker',
            'run',
            '--rm',
            ...platform,
            '-v',
            `${process.env['VSCODE_HOST_MOUNT']}:/root/vscode`,
            '-w',
            path.resolve('/root/vscode', dir),
            image,
            'sh',
            '-c',
            `chown -R root:root ${path.resolve('/root/vscode', dir)} && bun install --frozen-lockfile --cache-dir ${storeDir} && bun /root/vscode/build/npm/postinstall.ts --server-native`
        ]);
        await sudo(['chown', '-R', `${userinfo.uid}:${userinfo.gid}`, path.resolve(root, dir)]);
        if (fs.existsSync(path.join(root, '.build', 'bun-store-container'))) {
            await sudo([
                'chown',
                '-R',
                `${userinfo.uid}:${userinfo.gid}`,
                path.join(root, '.build', 'bun-store-container')
            ]);
        }
    } else {
        log(dir, 'Installing dependencies...');
        const output = await runBun(['install', '--frozen-lockfile'], path.join(root, dir), env);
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
    return applyEnv(
        { ...process.env },
        {
            CC: process.env.VSCODE_REMOTE_CC || undefined,
            CXX: process.env.VSCODE_REMOTE_CXX || undefined,
            CFLAGS: undefined,
            CXXFLAGS: process.env.VSCODE_REMOTE_CXXFLAGS || undefined,
            LDFLAGS: process.env.VSCODE_REMOTE_LDFLAGS || undefined
        }
    );
}

async function runInstalls(tasks: (() => Promise<void>)[]) {
    const failures: unknown[] = [];
    const run = async (task: () => Promise<void>) => {
        try {
            await task();
        } catch (error) {
            failures.push(error);
        }
    };
    if (process.env.VSCODE_SEQUENTIAL_NATIVE_INSTALLS) {
        for (const task of tasks) {
            await run(task);
        }
    } else {
        await Promise.all(tasks.map(run));
    }
    if (failures.length) {
        throw new AggregateError(failures, 'Dependency installation failed');
    }
}

function nativeOutputs(release: string): [string, number][] {
    const files = fs.globSync(['*.node', 'spawn-helper', 'conpty/*.dll', 'conpty/*.exe'], { cwd: release }).sort();
    return files.map((file) => [file, fs.statSync(path.join(release, file)).size]);
}

async function buildNativeModules(dir: string, env: NodeJS.ProcessEnv) {
    const nativeBuild = readNativeBuildConfig(dir);
    if (!nativeBuild?.modules) {
        throw new Error(`Missing nativeBuild.modules in ${dir}/package.json`);
    }
    const modules = path.join(dir, dir === root ? '' : 'server', 'node_modules');
    const nodeGyp = nodeGypArgs(root);
    const settings = getNativeBuildEnv(nativeBuild);
    applyEnv(env, settings);
    const inputs = createHash('sha256').update(
        JSON.stringify([
            settings,
            process.platform,
            env.npm_config_arch ?? process.arch,
            env.CC,
            env.CXX,
            env.CFLAGS,
            env.CXXFLAGS,
            env.LDFLAGS,
            env.npm_config_nodedir,
            packageJson.devDependencies?.['node-gyp']
        ])
    );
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
        const target = inputs
            .copy()
            .update(fs.readFileSync(path.join(cwd, 'package.json')))
            .digest('hex');
        const release = path.join(cwd, 'build', 'Release');
        if (
            fs.existsSync(stamp) &&
            fs.readFileSync(stamp, 'utf8') === target + JSON.stringify(nativeOutputs(release))
        ) {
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
        await runBun([...nodeGyp, 'rebuild', '--jobs=4'], cwd, env);
        if (name === 'node-pty') {
            await runBun(['scripts/post-install.js'], cwd, env);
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
        throw new Error(`Use "bun run setup" with Bun ${pinned}.`);
    }
    const desktop = !process.env.VSWORK_SKIP_DESKTOP_NATIVE;
    const remote = process.env.VSCODE_SKIP_REMOTE_INSTALL !== '1';
    await installHeaders(root, desktop, remote);

    const nativeTasks: (() => Promise<void>)[] = [];

    if (desktop) {
        nativeTasks.push(() => buildNativeModules(root, { ...process.env }));
    }
    // Build tools such as vsce-sign need host binaries even when cross-compiling.
    const hostEnv = applyEnv({ ...process.env, npm_config_arch: process.arch }, getNativeBuildEnv());
    nativeTasks.push(() => bunInstallAsync('build', hostEnv));
    if (remote) {
        nativeTasks.push(() => bunInstallAsync('build/runtimes', getRemoteEnv()));
    }
    await runInstalls(nativeTasks);

    await buildBrowserLibraries(root);
    finishCloudSandbox();
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
