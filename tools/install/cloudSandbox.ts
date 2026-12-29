/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';

import { isExpectedElectronInstalled } from '../../build/lib/electronVersion.ts';
import { getPinnedBunVersion } from '../../build/lib/toolchain.ts';

interface SandboxSetupOptions {
    env: NodeJS.ProcessEnv;
    platform: NodeJS.Platform;
    arch: string;
    root: string;
    home: string;
    run: (command: string, args: readonly string[], captureOutput?: boolean) => string;
}

const packages = [
    'build-essential',
    'ca-certificates',
    'curl',
    'pkg-config',
    'python3',
    'util-linux',
    'unzip',
    'libxkbfile-dev',
    'libkrb5-dev',
    'libgtk-3-dev',
    'libgbm-dev',
    'libnss3',
    'libasound2-dev',
    'xvfb',
    'rpm'
];

export function isCloudSandbox(
    env: NodeJS.ProcessEnv = process.env,
    platform: NodeJS.Platform = process.platform
): boolean {
    return platform === 'linux' && Boolean(env.GITHUB_ENVIRONMENT_ID?.trim());
}

function sandboxOptions(overrides: Partial<SandboxSetupOptions>): SandboxSetupOptions | undefined {
    const env = overrides.env ?? process.env;
    const platform = overrides.platform ?? process.platform;
    if (!isCloudSandbox(env, platform)) {
        return undefined;
    }

    const root = overrides.root ?? path.resolve(import.meta.dirname, '../..');
    return {
        env,
        platform,
        root,
        arch: overrides.arch ?? process.arch,
        home: overrides.home ?? os.homedir(),
        run:
            overrides.run ??
            ((command, args, captureOutput = false) => {
                const output = execFileSync(command, args, {
                    cwd: root,
                    env,
                    encoding: 'utf8',
                    stdio: ['ignore', captureOutput ? 'pipe' : 'inherit', 'inherit'],
                    timeout: 20 * 60 * 1000
                });
                return output ?? '';
            })
    };
}

/**
 * Prepare native-build and graphical prerequisites only in Mission Control cloud sandboxes.
 */
export function prepareCloudSandbox(overrides: Partial<SandboxSetupOptions> = {}): void {
    const options = sandboxOptions(overrides);
    if (!options) {
        return undefined;
    }
    const { run } = options;

    // Query all packages so missing prerequisites do not make dpkg-query itself fail.
    const installed = new Set(
        run('dpkg-query', ['-W', '-f=${Package} ${Status}\\n'], true)
            .split('\n')
            .filter((line) => line.endsWith(' install ok installed'))
            .map((line) => line.split(' ')[0])
    );
    const missing = packages.filter((name) => !installed.has(name));
    if (missing.length > 0) {
        console.log(`Cloud Sandbox: installing ${missing.join(', ')}.`);
        const asRoot = run('id', ['-u'], true).trim() === '0';
        const command = asRoot ? 'env' : 'sudo';
        const prefix = asRoot ? [] : ['-n', 'env'];
        const apt = [
            ...prefix,
            'DEBIAN_FRONTEND=noninteractive',
            'apt-get',
            '-o',
            'Acquire::Retries=3',
            '-o',
            'DPkg::Lock::Timeout=120'
        ];
        run(command, [...apt, 'update']);
        run(command, [...apt, 'install', '-y', '--no-install-recommends', ...missing]);
    }
}

function currentBunVersion(options: SandboxSetupOptions, executable = 'bun'): string | undefined {
    try {
        return options.run(executable, ['--version'], true).trim();
    } catch {
        return undefined;
    }
}

export function prepareCloudSandboxBun(overrides: Partial<SandboxSetupOptions> = {}): string | undefined {
    const options = sandboxOptions(overrides);
    if (!options) {
        return;
    }
    const { root, home, env, arch, run } = options;
    if (arch !== 'x64' && arch !== 'arm64') {
        throw new Error(`Cloud Sandbox setup: unsupported architecture ${arch}.`);
    }
    const version = getPinnedBunVersion(root);
    if (!version) {
        throw new Error('Cloud Sandbox setup: package.json must pin bun in its packageManager field.');
    }
    if (currentBunVersion(options) === version) {
        return 'bun';
    }
    const dirs = env.PATH?.split(path.delimiter).filter((dir) => path.isAbsolute(dir)) ?? [];
    const bin =
        dirs.find((dir) => fs.existsSync(path.join(dir, 'bun'))) ??
        dirs.find((dir) => dir === path.join(home, '.local/bin') || fs.existsSync(path.join(dir, 'node')));
    if (!bin) {
        throw new Error('Cloud Sandbox setup: cannot find a directory for Bun on PATH.');
    }
    const directory = path.join(home, '.local/share/vscode-cloud-sandbox', `bun-${version}`);
    const target = path.join(directory, 'bun');
    if (!fs.existsSync(target) || currentBunVersion(options, target) !== version) {
        const name = `bun-linux-${arch === 'arm64' ? 'aarch64' : 'x64'}`;
        const base = `https://github.com/oven-sh/bun/releases/download/bun-v${version}`;
        fs.mkdirSync(directory, { recursive: true });
        const temp = fs.mkdtempSync(path.join(directory, 'download-'));
        try {
            const download = (file: string) => {
                const output = path.join(temp, file);
                run('curl', [
                    '--fail',
                    '--location',
                    '--show-error',
                    '--retry',
                    '3',
                    '--connect-timeout',
                    '30',
                    '--max-time',
                    '300',
                    `${base}/${file}`,
                    '--output',
                    output
                ]);
                return output;
            };
            const archive = download(`${name}.zip`);
            const checksums = fs.readFileSync(download('SHASUMS256.txt'), 'utf8');
            const digest = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
            if (!checksums.split(/\r?\n/).includes(`${digest}  ${name}.zip`)) {
                throw new Error(`Cloud Sandbox setup: checksum verification failed for ${name}.zip.`);
            }
            run('unzip', ['-q', archive, `${name}/bun`, '-d', temp]);
            const executable = path.join(temp, name, 'bun');
            if (currentBunVersion(options, executable) !== version) {
                throw new Error(`Cloud Sandbox setup: downloaded Bun does not match ${version}.`);
            }
            fs.renameSync(executable, target);
        } finally {
            fs.rmSync(temp, { recursive: true, force: true });
        }
    }
    if (path.join(bin, 'bun') === target) {
        return target;
    }
    fs.mkdirSync(bin, { recursive: true });
    const link = path.join(bin, `.bun-vscode-cloud-${process.pid}`);
    fs.symlinkSync(target, link);
    try {
        fs.renameSync(link, path.join(bin, 'bun'));
    } finally {
        fs.rmSync(link, { force: true });
    }
    if (currentBunVersion(options) !== version) {
        throw new Error(`Cloud Sandbox setup: bun ${version} is not selected on PATH.`);
    }
    return target;
}

/**
 * Raise a sandbox process's soft descriptor limit so its future children inherit it.
 */
export function raiseCloudSandboxFileLimit(pid: number, overrides: Partial<SandboxSetupOptions> = {}): void {
    const options = sandboxOptions(overrides);
    if (!options) {
        return;
    }
    if (!Number.isSafeInteger(pid) || pid <= 1) {
        throw new Error('Cloud Sandbox setup: the file-limit target must be a process ID greater than 1.');
    }

    const requiredLimit = 1048576;
    const query = ['--pid', String(pid), '--nofile', '--noheadings', '--raw', '--output', 'SOFT,HARD'];
    const readLimits = () => {
        const values = options.run('prlimit', query, true).trim().split(/\s+/);
        const limits = values.map((value) => (value === 'unlimited' ? Infinity : Number(value)));
        if (
            values.length !== 2 ||
            limits.some((limit) => limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0))
        ) {
            throw new Error(`Cloud Sandbox setup: unable to read file-descriptor limits for process ${pid}.`);
        }
        return { soft: limits[0], hard: limits[1] };
    };

    const current = readLimits();
    if (current.soft >= requiredLimit) {
        return;
    }
    // Preserve higher hard limits; a cold sandbox may require raising both limits.
    const hard = current.hard < requiredLimit ? String(requiredLimit) : '';
    options.run('prlimit', ['--pid', String(pid), `--nofile=${requiredLimit}:${hard}`]);
    const updated = readLimits();
    if (updated.soft < requiredLimit || updated.hard < Math.max(current.hard, requiredLimit)) {
        throw new Error(
            `Cloud Sandbox setup: process ${pid} still has a file-descriptor limit below ${requiredLimit}.`
        );
    }
    console.log(`Cloud Sandbox: raised process ${pid}'s file-descriptor limit to ${requiredLimit}.`);
}

/**
 * Download the repository's Electron and Playwright builds after dependencies are installed.
 */
export function finishCloudSandbox(overrides: Partial<SandboxSetupOptions> = {}): void {
    const options = sandboxOptions(overrides);
    if (!options) {
        return;
    }
    console.log('Cloud Sandbox: preparing Electron and Playwright (use xvfb-run -a for headless GUI commands).');
    if (!isExpectedElectronInstalled(options.root)) {
        options.run('bun', ['run', 'electron', options.arch]);
    }

    // Browser downloads check their own caches; only repeat apt setup for a new host or Playwright version.
    const stateFile = path.join(options.root, '.build', 'cloud-sandbox-playwright-deps');
    const state = createHash('sha256')
        .update(options.env.GITHUB_ENVIRONMENT_ID!)
        .update(fs.readFileSync(path.join(options.root, 'node_modules', '@playwright', 'test', 'package.json')))
        .digest('hex');
    const installed = fs.existsSync(stateFile) && fs.readFileSync(stateFile, 'utf8') === state;
    options.run('bun', ['run', 'playwright-install', ...(installed ? [] : ['--with-deps'])]);
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, state);
}
