/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { createHash } from 'node:crypto';
import path from 'path';

import { $ } from 'bun';

import packageJson from '../../package.json' with { type: 'json' };
import { getNativeBuildEnv, headerOverlayDir, nodeGypArgs, readNativeBuildConfig } from './nativeBuildEnv.ts';

const root = fs.realpathSync.native(path.dirname(path.dirname(import.meta.dirname)));

function log(dir: string, message: string) {
    if (process.stdout.isTTY) {
        console.log(`\x1b[34m[${dir}]\x1b[0m`, message);
    } else {
        console.log(`[${dir}]`, message);
    }
}

async function runBun(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    const result = await $`${process.execPath} ${args} 2>&1`.cwd(cwd).env(env).quiet().nothrow();
    if (result.exitCode !== 0) {
        throw new Error(`bun ${args.join(' ')} exited with code ${result.exitCode}\n${result.text()}`);
    }
}

/**
 * Applies native module build variables (`undefined` removes a variable).
 */
export function applyEnv(env: NodeJS.ProcessEnv, values: Record<string, string | undefined>): NodeJS.ProcessEnv {
    for (const [key, value] of Object.entries(values)) {
        if (value === undefined) {
            delete env[key];
        } else {
            env[key] = value;
        }
    }
    return env;
}

function nativeOutputs(release: string): [string, number][] {
    const files = fs.globSync(['*.node', 'spawn-helper', 'conpty/*.dll', 'conpty/*.exe'], { cwd: release }).sort();
    return files.map((file) => [file, fs.statSync(path.join(release, file)).size]);
}

function copyNativeOutputs(from: string, to: string, outputs: [string, number][]) {
    for (const [file] of outputs) {
        fs.cpSync(path.join(from, file), path.join(to, file));
    }
}

export async function buildNativeModules(dir: string, env: NodeJS.ProcessEnv) {
    const nativeBuild = readNativeBuildConfig(dir);
    if (!nativeBuild?.modules) {
        throw new Error(`Missing nativeBuild.modules in ${dir}/package.json`);
    }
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
        const cwd = fs.realpathSync(path.join(dir, 'node_modules', name));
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
            const contents = JSON.stringify(files);
            if (files.length && fs.readFileSync(path.join(cache, 'outputs.json'), 'utf8') === contents) {
                copyNativeOutputs(cache, release, files);
                fs.writeFileSync(stamp, target + contents);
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
        const contents = JSON.stringify(outputs);
        fs.writeFileSync(stamp, target + contents);
        if (cache && outputs.length) {
            copyNativeOutputs(release, cache, outputs);
            fs.writeFileSync(path.join(cache, 'outputs.json'), contents);
        }
    }
}
