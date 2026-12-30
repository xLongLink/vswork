/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { suite, test, type TestContext } from 'node:test';

import {
    finishCloudSandbox,
    prepareCloudSandbox,
    prepareCloudSandboxBun,
    raiseCloudSandboxFileLimit
} from '../../../tools/install/cloudSandbox.ts';
import { isExpectedElectronInstalled } from '../../../web/desktop/build/electronVersion.ts';

const repositoryRoot = path.resolve(import.meta.dirname, '../../..');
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
const installedPackages = packages.map((name) => `${name} install ok installed`).join('\n');

function fixture(t: TestContext): string {
    const parent = path.join(repositoryRoot, '.build');
    fs.mkdirSync(parent, { recursive: true });
    const directory = fs.mkdtempSync(path.join(parent, 'cloud-sandbox-test-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    fs.writeFileSync(
        path.join(directory, 'package.json'),
        JSON.stringify({
            devDependencies: { electron: '43.7.7' },
            nativeBuild: { runtime: 'electron', disturl: 'https://electronjs.org/headers' }
        })
    );
    fs.mkdirSync(path.join(directory, 'host-bin'));
    for (const executable of ['node', 'npm', 'npx']) {
        fs.writeFileSync(path.join(directory, 'host-bin', executable), '', { mode: 0o755 });
    }
    return directory;
}

function copyRepositoryFile(root: string, file: string): void {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.copyFileSync(path.join(repositoryRoot, file), path.join(root, file));
}

/**
 * Environment variables that put node-gyp's header cache inside the fixture `root`.
 */
function headerCacheEnv(root: string): NodeJS.ProcessEnv {
    return {
        HOME: root,
        USERPROFILE: root,
        LOCALAPPDATA: path.join(root, 'local-app-data'),
        XDG_CACHE_HOME: path.join(root, 'cache-home')
    };
}

void suite('Cloud Sandbox install setup', () => {
    void test('uses pinned Bun on PATH without requiring Node or downloading anything', (t) => {
        const root = fixture(t);
        fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'bun@1.5.0' }));
        const options = {
            root,
            platform: 'linux' as const,
            arch: 'x64',
            env: { GITHUB_ENVIRONMENT_ID: 'test', PATH: '' },
            run(command: string) {
                assert.equal(command, 'bun');
                return '1.5.0\n';
            }
        };
        assert.equal(prepareCloudSandboxBun(options), 'bun');
        assert.throws(() => prepareCloudSandboxBun({ ...options, arch: 'riscv64' }), /unsupported architecture/);
        fs.writeFileSync(path.join(root, 'package.json'), '{}');
        assert.throws(() => prepareCloudSandboxBun(options), /must pin bun/);
    });

    for (const scenario of ['valid', 'network failure', 'bad checksum', 'wrong version']) {
        void test(
            `validates Bun before replacing a stale sandbox cache: ${scenario}`,
            { skip: process.platform === 'win32' },
            (t) => {
                const root = fixture(t);
                fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'bun@1.5.0' }));
                const bin = path.join(root, 'host-bin');
                const link = path.join(bin, 'bun');
                const cache = path.join(root, '.local/share/vscode-cloud-sandbox/bun-1.5.0');
                const target = path.join(cache, 'bun');
                fs.mkdirSync(cache, { recursive: true });
                fs.writeFileSync(target, 'stale');
                fs.writeFileSync(link, 'old');
                const options = {
                    root,
                    home: root,
                    platform: 'linux' as const,
                    arch: 'arm64',
                    env: { GITHUB_ENVIRONMENT_ID: 'test', PATH: bin },
                    run(command: string, args: readonly string[]) {
                        if (command === 'curl') {
                            if (scenario === 'network failure') {
                                throw new Error(scenario);
                            }
                            const file = args.at(-1)!;
                            const hash = createHash('sha256').update('archive').digest('hex');
                            fs.writeFileSync(
                                file,
                                file.endsWith('.zip')
                                    ? 'archive'
                                    : `${scenario === 'bad checksum' ? 'bad' : hash}  bun-linux-aarch64.zip\n`
                            );
                        } else if (command === 'unzip') {
                            assert.notEqual(scenario, 'bad checksum');
                            const file = path.join(args.at(-1)!, 'bun-linux-aarch64/bun');
                            fs.mkdirSync(path.dirname(file));
                            fs.writeFileSync(file, scenario === 'wrong version' ? '1.4.0' : '1.5.0', { mode: 0o755 });
                        } else {
                            return fs.readFileSync(command === 'bun' ? link : command, 'utf8');
                        }
                        return '';
                    }
                };
                if (scenario === 'valid') {
                    assert.equal(prepareCloudSandboxBun(options), target);
                    assert.equal(fs.realpathSync(link), fs.realpathSync(target));
                    assert.equal(fs.readFileSync(link, 'utf8'), '1.5.0');
                    fs.unlinkSync(link);
                    assert.equal(
                        prepareCloudSandboxBun({
                            ...options,
                            run(command, args) {
                                if (command === 'curl') {
                                    throw new Error('offline');
                                }
                                return options.run(command, args);
                            }
                        }),
                        target
                    );
                } else {
                    assert.throws(
                        () => prepareCloudSandboxBun(options),
                        /network failure|checksum verification failed|does not match/
                    );
                    assert.equal(fs.readFileSync(link, 'utf8'), 'old');
                    assert.equal(fs.readFileSync(target, 'utf8'), 'stale');
                }
                assert.deepStrictEqual(fs.readdirSync(cache), ['bun']);
                assert.deepStrictEqual(fs.readdirSync(bin).sort(), ['bun', 'node', 'npm', 'npx']);
                for (const file of ['node', 'npm', 'npx']) {
                    assert.equal(fs.readFileSync(path.join(bin, file), 'utf8'), '');
                }
            }
        );
    }

    void test('does nothing outside Linux cloud sandboxes, without touching the filesystem', () => {
        const run = () => {
            throw new Error('A local install must not run sandbox commands.');
        };
        for (const options of [
            { platform: 'linux' as const, env: {} },
            { platform: 'linux' as const, env: { GITHUB_ENVIRONMENT_ID: '' } },
            { platform: 'linux' as const, env: { GITHUB_ENVIRONMENT_ID: ' ' } },
            { platform: 'darwin' as const, env: { GITHUB_ENVIRONMENT_ID: 'environment' } },
            { platform: 'win32' as const, env: { GITHUB_ENVIRONMENT_ID: 'environment' } },
            { platform: 'linux' as const, env: { GH_TOKEN: 'not-a-sandbox-marker', CI: 'true', CODESPACES: 'true' } }
        ]) {
            prepareCloudSandbox({ ...options, run, root: '/nonexistent' });
            prepareCloudSandboxBun({ ...options, run, root: '/nonexistent' });
            raiseCloudSandboxFileLimit(0, { ...options, run, root: '/nonexistent' });
            finishCloudSandbox({ ...options, run, root: '/nonexistent' });
        }
    });

    void test('raises the sandbox process soft limit, preserves the hard limit, and verifies the result', () => {
        const calls: { command: string; args: readonly string[] }[] = [];
        const responses = ['1024 2097152', '1048576 2097152'];
        raiseCloudSandboxFileLimit(4321, {
            platform: 'linux',
            env: { GITHUB_ENVIRONMENT_ID: 'environment' },
            run: (command, args, captureOutput) => {
                calls.push({ command, args });
                return captureOutput ? responses.shift()! : '';
            }
        });
        const query = ['--pid', '4321', '--nofile', '--noheadings', '--raw', '--output', 'SOFT,HARD'];
        assert.deepStrictEqual(calls, [
            { command: 'prlimit', args: query },
            { command: 'prlimit', args: ['--pid', '4321', '--nofile=1048576:'] },
            { command: 'prlimit', args: query }
        ]);
    });

    void test('leaves sufficient or unlimited soft limits unchanged', () => {
        const calls: string[][] = [];
        for (const limits of ['1048576 1048576', '2097152 2097152', 'unlimited unlimited']) {
            raiseCloudSandboxFileLimit(4321, {
                platform: 'linux',
                env: { GITHUB_ENVIRONMENT_ID: 'environment' },
                run: (_command, args) => {
                    calls.push([...args]);
                    return limits;
                }
            });
        }
        assert.deepStrictEqual(
            calls,
            Array.from({ length: 3 }, () => [
                '--pid',
                '4321',
                '--nofile',
                '--noheadings',
                '--raw',
                '--output',
                'SOFT,HARD'
            ])
        );
    });

    void test('raises a too-low hard limit along with the soft limit', () => {
        const calls: string[][] = [];
        const responses = ['1024 4096', '1048576 1048576'];
        raiseCloudSandboxFileLimit(4321, {
            platform: 'linux',
            env: { GITHUB_ENVIRONMENT_ID: 'environment' },
            run: (_command, args, captureOutput) => {
                calls.push([...args]);
                return captureOutput ? responses.shift()! : '';
            }
        });
        assert.deepStrictEqual(calls[1], ['--pid', '4321', '--nofile=1048576:1048576']);
    });

    void test('rejects unsafe target IDs and malformed limit responses', () => {
        const options = { platform: 'linux' as const, env: { GITHUB_ENVIRONMENT_ID: 'environment' } };
        for (const pid of [0, 1, -1, NaN, 1.5]) {
            assert.throws(
                () =>
                    raiseCloudSandboxFileLimit(pid, {
                        ...options,
                        run: () => {
                            throw new Error('Invalid target must not run prlimit');
                        }
                    }),
                /process ID greater than 1/
            );
        }
        for (const output of ['', 'invalid response', '1024', '1024 1048576 unexpected']) {
            assert.throws(
                () => raiseCloudSandboxFileLimit(4321, { ...options, run: () => output }),
                /unable to read file-descriptor limits/
            );
        }
    });

    void test('reports denied or ineffective file-limit updates rather than continuing', () => {
        for (const denied of [true, false]) {
            assert.throws(
                () =>
                    raiseCloudSandboxFileLimit(4321, {
                        platform: 'linux',
                        env: { GITHUB_ENVIRONMENT_ID: 'environment' },
                        run: (_command, _args, captureOutput) => {
                            if (!captureOutput && denied) {
                                throw new Error('prlimit permission denied');
                            }
                            return '1024 1048576';
                        }
                    }),
                denied ? /permission denied/ : /still has a file-descriptor limit below/
            );
        }
    });

    void test('future child commands inherit the raised limit on Linux', (t) => {
        if (process.platform !== 'linux') {
            t.skip('prlimit and Linux process limits are required.');
            return;
        }
        const root = fixture(t);
        const script = path.join(root, 'file-limit-inheritance.ts');
        fs.writeFileSync(
            script,
            `
			import { execFileSync, spawnSync } from 'node:child_process';
			import { raiseCloudSandboxFileLimit } from ${JSON.stringify(new URL('../../../tools/install/cloudSandbox.ts', import.meta.url).href)};
			const hard = execFileSync('prlimit', ['--pid', String(process.pid), '--nofile', '--noheadings', '--raw', '--output', 'HARD'], { encoding: 'utf8' }).trim();
			if (hard !== 'unlimited' && Number(hard) < 1048576) {
				const probe = spawnSync('prlimit', ['--pid', String(process.pid), '--nofile=1048576:1048576'], {
					encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' },
				});
				if (probe.status === 1 && probe.stderr.includes('Operation not permitted')) {
					console.error('The Linux host cannot raise its hard file limit of ' + hard + ' to 1048576.');
					process.exit(77);
				}
				if (probe.status !== 0) {
					throw probe.error ?? new Error(probe.stderr);
				}
			}
			execFileSync('prlimit', ['--pid', String(process.pid), '--nofile=1024:']);
			raiseCloudSandboxFileLimit(process.pid, { env: { ...process.env, GITHUB_ENVIRONMENT_ID: 'test-environment' } });
			const inherited = execFileSync('/bin/sh', ['-c', 'ulimit -Sn'], { encoding: 'utf8' }).trim();
			console.log(JSON.stringify({ inherited }));
		`
        );
        const result = spawnSync(process.execPath, [script], { encoding: 'utf8', timeout: 10_000 });
        if (result.status === 77) {
            t.skip(result.stderr.trim());
            return;
        }
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.deepStrictEqual(JSON.parse(result.stdout.trim().split('\n').at(-1)!), { inherited: '1048576' });
    });

    void test('only installs missing packages, using noninteractive sudo for non-root users', (t) => {
        const root = fixture(t);
        const calls: { command: string; args: readonly string[] }[] = [];
        const options = {
            root,
            platform: 'linux' as const,
            arch: 'x64',
            nodeVersion: '24.18.0',
            env: { GITHUB_ENVIRONMENT_ID: 'environment' },
            run: (command: string, args: readonly string[]) => {
                calls.push({ command, args });
                return command === 'dpkg-query'
                    ? installedPackages.replace('xvfb install ok installed', 'xvfb deinstall ok config-files')
                    : '1000\n';
            }
        };
        prepareCloudSandbox(options);
        assert.deepStrictEqual(calls, [
            { command: 'dpkg-query', args: ['-W', '-f=${Package} ${Status}\\n'] },
            { command: 'id', args: ['-u'] },
            {
                command: 'sudo',
                args: [
                    '-n',
                    'env',
                    'DEBIAN_FRONTEND=noninteractive',
                    'apt-get',
                    '-o',
                    'Acquire::Retries=3',
                    '-o',
                    'DPkg::Lock::Timeout=120',
                    'update'
                ]
            },
            {
                command: 'sudo',
                args: [
                    '-n',
                    'env',
                    'DEBIAN_FRONTEND=noninteractive',
                    'apt-get',
                    '-o',
                    'Acquire::Retries=3',
                    '-o',
                    'DPkg::Lock::Timeout=120',
                    'install',
                    '-y',
                    '--no-install-recommends',
                    'xvfb'
                ]
            }
        ]);
    });

    void test('does not use sudo as root and propagates prerequisite failures', (t) => {
        const root = fixture(t);
        const calls: string[] = [];
        assert.throws(
            () =>
                prepareCloudSandbox({
                    root,
                    platform: 'linux',
                    arch: 'x64',
                    env: { GITHUB_ENVIRONMENT_ID: 'environment' },
                    run: (command, args) => {
                        calls.push(command);
                        if (command === 'dpkg-query') {
                            return '';
                        }
                        if (command === 'id') {
                            return '0';
                        }
                        if (args.includes('install')) {
                            throw new Error('apt install failed');
                        }
                        return '';
                    }
                }),
            /apt install failed/
        );
        assert.deepStrictEqual(calls, ['dpkg-query', 'id', 'env', 'env']);
    });

    void test('checks browser downloads on cached installs without repeating Playwright OS setup', (t) => {
        const root = fixture(t);
        const playwright = path.join(root, 'node_modules', '@playwright', 'test');
        fs.mkdirSync(playwright, { recursive: true });
        fs.writeFileSync(path.join(playwright, 'package.json'), '{"version":"1.56.0"}');
        const calls: { command: string; args: readonly string[] }[] = [];
        const options = {
            root,
            platform: 'linux' as const,
            arch: 'x64',
            env: { GITHUB_ENVIRONMENT_ID: 'environment' },
            run: (command: string, args: readonly string[]) => {
                calls.push({ command, args });
                return '';
            }
        };
        finishCloudSandbox(options);
        finishCloudSandbox(options);
        fs.writeFileSync(path.join(playwright, 'package.json'), '{"version":"1.57.0"}');
        finishCloudSandbox(options);
        finishCloudSandbox({ ...options, env: { GITHUB_ENVIRONMENT_ID: 'replacement' } });
        assert.deepStrictEqual(
            calls,
            [true, false, true, true].flatMap((withDeps) => [
                { command: 'bun', args: ['run', 'electron', 'x64'] },
                { command: 'bun', args: ['run', 'playwright-install', ...(withDeps ? ['--with-deps'] : [])] }
            ])
        );
    });

    void test('does not report success when browser setup fails', (t) => {
        const root = fixture(t);
        assert.throws(
            () =>
                finishCloudSandbox({
                    root,
                    platform: 'linux',
                    env: { GITHUB_ENVIRONMENT_ID: 'environment' },
                    run: () => {
                        throw new Error('Electron download failed');
                    }
                }),
            /Electron download failed/
        );
    });

    void test('reuses the expected Electron cache offline and refreshes absent or stale versions', (t) => {
        const root = fixture(t);
        const versionFile = path.join(root, '.build/electron/version');
        fs.mkdirSync(path.dirname(versionFile), { recursive: true });
        fs.mkdirSync(path.join(root, 'node_modules/@playwright/test'), { recursive: true });
        fs.writeFileSync(path.join(root, 'node_modules/@playwright/test/package.json'), '{"version":"1.56.0"}');
        const results = [];
        for (const version of ['43.7.7', 'v43.7.7\n', '43.7.6', undefined]) {
            if (version === undefined) {
                fs.unlinkSync(versionFile);
            } else {
                fs.writeFileSync(versionFile, version);
            }
            const calls: string[][] = [];
            finishCloudSandbox({
                root,
                platform: 'linux',
                arch: 'x64',
                env: { GITHUB_ENVIRONMENT_ID: 'environment' },
                run: (command, args) => {
                    assert.equal(command, 'bun');
                    calls.push([...args]);
                    if (args.includes('electron') && version?.trim().replace(/^v/, '') === '43.7.7') {
                        throw new Error('Cached Electron must not need the network');
                    }
                    return '';
                }
            });
            results.push({ expectedInstalled: isExpectedElectronInstalled(root), calls });
        }
        assert.deepStrictEqual(results, [
            { expectedInstalled: true, calls: [['run', 'playwright-install', '--with-deps']] },
            { expectedInstalled: true, calls: [['run', 'playwright-install']] },
            {
                expectedInstalled: false,
                calls: [
                    ['run', 'electron', 'x64'],
                    ['run', 'playwright-install']
                ]
            },
            {
                expectedInstalled: false,
                calls: [
                    ['run', 'electron', 'x64'],
                    ['run', 'playwright-install']
                ]
            }
        ]);
    });

    void test('retries Playwright OS setup after failure rather than caching success', (t) => {
        const root = fixture(t);
        fs.mkdirSync(path.join(root, 'node_modules', '@playwright', 'test'), { recursive: true });
        fs.writeFileSync(
            path.join(root, 'node_modules', '@playwright', 'test', 'package.json'),
            '{"version":"1.56.0"}'
        );
        const calls: string[][] = [];
        const options = {
            root,
            platform: 'linux' as const,
            env: { GITHUB_ENVIRONMENT_ID: 'environment' },
            run: (command: string, args: readonly string[]) => {
                if (args.includes('playwright-install')) {
                    calls.push([...args]);
                    throw new Error('Playwright prerequisites failed');
                }
                assert.equal(command, 'bun');
                return '';
            }
        };
        for (let attempt = 0; attempt < 2; attempt++) {
            assert.throws(() => finishCloudSandbox(options), /Playwright prerequisites failed/);
        }
        assert.deepStrictEqual(
            { calls, saved: fs.existsSync(path.join(root, '.build', 'cloud-sandbox-playwright-deps')) },
            { calls: Array.from({ length: 2 }, () => ['run', 'playwright-install', '--with-deps']), saved: false }
        );
    });

    void test('cold and frozen installs prepare headers before building for Electron', (t) => {
        const root = fixture(t);
        const setupDirectory = path.join(root, 'tools/install');
        for (const file of [
            'tools/install/preinstall.ts',
            'tools/install/postinstall.ts',
            'tools/install/native.ts',
            'api/server/build/install.ts',
            'tools/install/nodeGypHeaders.ts',
            'tools/install/nativeBuildEnv.ts',
            'tools/install/toolchain.ts',
            'web/desktop/build/headers/v8-source-location.h',
            'web/desktop/build/headers/v8config.h'
        ]) {
            copyRepositoryFile(root, file);
        }
        fs.writeFileSync(
            path.join(setupDirectory, 'cloudSandbox.ts'),
            `
			import fs from 'node:fs';
			export function isCloudSandbox() { return Boolean(process.env.GITHUB_ENVIRONMENT_ID); }
			export function prepareCloudSandbox() { fs.appendFileSync('calls', 'prepare\\n'); }
			export function prepareCloudSandboxBun() { fs.appendFileSync('calls', 'bun\\n'); return process.execPath; }
			export function raiseCloudSandboxFileLimit(pid) {
				if (!Number.isSafeInteger(pid) || pid <= 1) { throw new Error('Invalid limit target'); }
				fs.appendFileSync('calls', 'limit\\n');
				fs.appendFileSync('limit-targets', pid + '\\n');
			}
			export function finishCloudSandbox() { fs.appendFileSync('calls', 'finish\\n'); }
		`
        );
        fs.mkdirSync(path.join(root, 'electron'));
        fs.writeFileSync(
            path.join(root, 'electron/package.json'),
            JSON.stringify({ name: 'electron', version: '43.7.7' })
        );
        fs.mkdirSync(path.join(root, 'web/core/build'), { recursive: true });
        fs.writeFileSync(
            path.join(root, 'web/core/build/browserLibraries.ts'),
            "import fs from 'node:fs'; export function buildBrowserLibraries() { fs.appendFileSync('calls', 'browser\\n'); }"
        );
        const manifest = path.join(root, 'package.json');
        const packageJson = {
            name: 'sandbox-install-test',
            workspaces: ['electron'],
            version: '1.0.0',
            type: 'module',
            scripts: { postinstall: 'bun tools/install/postinstall.ts' },
            devDependencies: { electron: '43.7.7' },
            nativeBuild: { runtime: 'electron', disturl: 'https://electronjs.org/headers', modules: [] }
        };
        fs.writeFileSync(manifest, JSON.stringify(packageJson));
        const nodeGyp = path.join(root, 'node-gyp.mjs');
        fs.writeFileSync(
            nodeGyp,
            `
			import fs from 'node:fs';
			import { getNodeGypHeadersDirectory } from './tools/install/nodeGypHeaders.ts';
			if (process.argv[2] === 'rebuild') {
				if (process.env.npm_config_target !== '43.7.7') { throw new Error('Incorrect target'); }
				fs.mkdirSync('build/Release', { recursive: true });
				fs.writeFileSync('build/Release/test.node', 'native output');
				fs.appendFileSync(${JSON.stringify(path.join(root, 'calls'))}, 'native\\n');
			} else {
				fs.mkdirSync(getNodeGypHeadersDirectory(process.argv.at(-1)), { recursive: true });
				fs.appendFileSync(${JSON.stringify(path.join(root, 'calls'))}, 'headers\\n');
			}
		`
        );
        const inheritedEnv = Object.fromEntries(
            Object.entries(process.env).filter(([key]) => !/^(npm|bun)_config_/i.test(key))
        );
        const env = {
            ...inheritedEnv,
            GITHUB_ENVIRONMENT_ID: '',
            VSWORK_NATIVE: 'desktop',
            VSWORK_NATIVE_CACHE: '',
            npm_config_user_agent: '',
            // The preinstall checks for Visual Studio on Windows; any existing folder passes.
            vs2026_install: root,
            npm_config_node_gyp: nodeGyp,
            // node-gyp's header cache, where the preinstall overlays the custom headers.
            ...headerCacheEnv(root)
        };
        const options = { cwd: root, encoding: 'utf8' as const, timeout: 30_000, env };
        // Keep lockfiles current, so that installs also succeed where CI makes them frozen by default.
        const updateLockfile = (cwd: string) => {
            const result = spawnSync('bun', ['install', '--lockfile-only'], { ...options, cwd });
            assert.equal(result.status, 0, result.stdout + result.stderr);
        };
        updateLockfile(root);

        const plain = spawnSync('bun', ['install'], { ...options, env: { ...env, VSWORK_NATIVE: '' } });
        assert.equal(plain.status, 0, plain.stdout + plain.stderr);
        assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8'), 'browser\n');
        fs.unlinkSync(path.join(root, 'calls'));

        const results = [];
        for (const args of [['install'], ['install', '--frozen-lockfile']]) {
            const result = spawnSync('bun', [...args], options);
            assert.equal(result.status, 0, result.stdout + result.stderr);
            results.push(fs.readFileSync(path.join(root, 'calls'), 'utf8'));
            fs.unlinkSync(path.join(root, 'calls'));
        }
        assert.deepStrictEqual(results, ['browser\nheaders\nfinish\n', 'browser\nheaders\nfinish\n']);

        if (process.platform === 'win32') {
            return; // The cold sandbox path is Linux-only.
        }
        const native = path.join(root, 'native');
        fs.mkdirSync(native);
        fs.writeFileSync(
            path.join(native, 'package.json'),
            JSON.stringify({ name: 'sandbox-native-test', version: '1.0.0' })
        );
        const nativePackage = {
            ...packageJson,
            nativeBuild: { ...packageJson.nativeBuild, modules: ['sandbox-native-test'] },
            dependencies: { 'sandbox-native-test': 'file:./native' }
        };
        fs.writeFileSync(manifest, JSON.stringify(nativePackage));
        updateLockfile(root);
        const coldInstall = spawnSync('bun', ['install'], options);
        assert.equal(coldInstall.status, 0, coldInstall.stdout + coldInstall.stderr);
        assert.deepStrictEqual(fs.readFileSync(path.join(root, 'calls'), 'utf8').split('\n').filter(Boolean), [
            'browser',
            'headers',
            'native',
            'finish'
        ]);
        fs.unlinkSync(path.join(root, 'calls'));
        // Bun replaces file: dependencies on install, so exercise the cache on the same installed module.
        const rebuild = (flags = process.env.CXXFLAGS, cache = '') => {
            const result = spawnSync('bun', ['tools/install/postinstall.ts'], {
                ...options,
                env: { ...env, CXXFLAGS: flags, VSWORK_NATIVE_CACHE: cache }
            });
            assert.equal(result.status, 0, result.stdout + result.stderr);
            const calls = fs.readFileSync(path.join(root, 'calls'), 'utf8');
            fs.unlinkSync(path.join(root, 'calls'));
            return calls.includes('native\n');
        };
        const binary = path.join(root, 'node_modules/sandbox-native-test/build/Release/test.node');
        assert.equal(rebuild(), false);
        fs.unlinkSync(binary);
        assert.equal(rebuild(), true);
        assert.equal(fs.readFileSync(binary, 'utf8'), 'native output');
        const cache = path.join(root, 'native-cache');
        assert.equal(rebuild('-DTEST_BUILD=1', cache), true);
        fs.unlinkSync(binary);
        assert.equal(rebuild('-DTEST_BUILD=1', cache), false);
        assert.equal(fs.readFileSync(binary, 'utf8'), 'native output');
        assert.equal(rebuild('-DTEST_BUILD=1'), false);
        fs.rmSync(path.join(root, 'node_modules'), { recursive: true, force: true });

        fs.mkdirSync(path.join(root, 'build/runtimes'), { recursive: true });
        fs.writeFileSync(path.join(root, 'build/runtimes/package.json'), '{}');
        copyRepositoryFile(root, 'tools/install/cloudSandboxSetup.ts');
        const runSetup = () =>
            spawnSync(process.execPath, ['tools/install/cloudSandboxSetup.ts', '--agent-pid', String(process.pid)], {
                ...options,
                env: { ...env, HOME: root, GITHUB_ENVIRONMENT_ID: 'test-environment' }
            });
        const installCommands = [['install'], ['install', '--frozen-lockfile']];
        for (const [index, args] of installCommands.entries()) {
            const startup = runSetup();
            assert.equal(startup.status, 0, startup.stdout + startup.stderr);
            const targetPids = fs.readFileSync(path.join(root, 'limit-targets'), 'utf8').trim().split('\n').map(Number);
            assert.deepStrictEqual(
                { agent: targetPids[0], setupIsSeparateProcess: targetPids[1] !== process.pid },
                { agent: process.pid, setupIsSeparateProcess: true }
            );
            fs.unlinkSync(path.join(root, 'limit-targets'));
            const installAfterStartup = spawnSync('bun', [...args], options);
            assert.equal(installAfterStartup.status, 0, installAfterStartup.stdout + installAfterStartup.stderr);
            // The setup runs the preinstall once per fingerprint; every install runs it again.
            assert.deepStrictEqual(fs.readFileSync(path.join(root, 'calls'), 'utf8').split('\n').filter(Boolean), [
                ...(index === 0 ? ['prepare'] : []),
                'bun',
                'limit',
                'limit',
                ...(index === 0 ? ['headers'] : []),
                'browser',
                'headers',
                'native',
                'finish'
            ]);
            fs.unlinkSync(path.join(root, 'calls'));
            fs.rmSync(path.join(root, 'node_modules'), { recursive: true, force: true });
        }
        // Fail preinstall before the node-gyp retry loop.
        fs.writeFileSync(
            manifest,
            JSON.stringify({ ...nativePackage, nativeBuild: { ...nativePackage.nativeBuild, disturl: undefined } })
        );
        const failedStartup = runSetup();
        assert.notEqual(failedStartup.status, 0);
        assert.match(failedStartup.stdout + failedStartup.stderr, /"disturl" is required/);
        assert.ok(!failedStartup.stdout.includes('prerequisites are ready'));
    });

    void test('the dev launcher uses the existing shared-memory workaround for Linux Cloud Sandboxes', (t) => {
        if (process.platform !== 'linux') {
            t.skip('Linux Cloud Sandbox');
            return;
        }
        const root = fixture(t);
        for (const file of [
            'web/desktop/build/code.sh',
            'web/desktop/build/dev.ts',
            'web/desktop/build/launch.ts',
            'web/desktop/build/electronVersion.ts',
            'tools/install/nativeBuildEnv.ts'
        ]) {
            const target = path.join(root, file);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.copyFileSync(path.join(repositoryRoot, file), target);
        }
        fs.mkdirSync(path.join(root, '.build/electron'), { recursive: true });
        fs.writeFileSync(path.join(root, 'product.json'), JSON.stringify({ applicationName: 'code' }));
        fs.writeFileSync(path.join(root, '.build/electron/code'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
        const launch = (...args: string[]) => {
            const result = spawnSync('bash', [path.join(root, 'web/desktop/build/code.sh'), ...args], {
                encoding: 'utf8',
                timeout: 10_000,
                env: { ...process.env, GITHUB_ENVIRONMENT_ID: 'environment', VSCODE_SKIP_PRELAUNCH: '1' }
            });
            assert.equal(result.status, 0, result.stderr);
            return result.stdout.trim().split('\n');
        };
        assert.deepStrictEqual(launch('--test-launch'), [
            '.',
            '--disable-extension=vscode.vscode-api-tests',
            '--disable-dev-shm-usage',
            '--test-launch'
        ]);
        assert.deepStrictEqual(launch('--extensionTestsPath', 'folder with spaces'), [
            '.',
            '--disable-dev-shm-usage',
            '--extensionTestsPath',
            'folder with spaces'
        ]);
    });

    void test('startup continues under the selected Bun executable without a manual second invocation', (t) => {
        if (process.platform === 'win32') {
            t.skip('The sandbox startup executable fixture uses a POSIX shell.');
            return;
        }
        const root = fixture(t);
        const setupDirectory = path.join(root, 'tools/install');
        fs.mkdirSync(path.join(root, 'build/runtimes'), { recursive: true });
        fs.writeFileSync(path.join(root, 'build/runtimes/package.json'), '{}');
        // Run the header setup with the selected Bun executable.
        const selectedBun = path.join(root, 'selected', 'bun');
        fs.mkdirSync(path.dirname(selectedBun));
        const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
        fs.writeFileSync(
            selectedBun,
            `#!/bin/sh
export SELECTED_BUN_EXECUTED=1
exec ${quote(process.execPath)} "$@"
`,
            { mode: 0o755 }
        );
        copyRepositoryFile(root, 'tools/install/cloudSandboxSetup.ts');
        copyRepositoryFile(root, 'tools/install/nativeBuildEnv.ts');
        copyRepositoryFile(root, 'tools/install/nodeGypHeaders.ts');
        copyRepositoryFile(root, 'tools/install/toolchain.ts');

        fs.writeFileSync(
            path.join(setupDirectory, 'cloudSandbox.ts'),
            `
			export function isCloudSandbox() { return true; }
			export function prepareCloudSandbox() {}
			export function prepareCloudSandboxBun() { return ${JSON.stringify(selectedBun)}; }
			export function raiseCloudSandboxFileLimit() {}
		`
        );
        fs.writeFileSync(
            path.join(setupDirectory, 'preinstall.ts'),
            `
			import assert from 'node:assert/strict';
			import fs from 'node:fs';
			import { getNodeGypHeadersDirectory } from './nodeGypHeaders.ts';
			assert.equal(process.env.SELECTED_BUN_EXECUTED, '1');
			fs.mkdirSync(getNodeGypHeadersDirectory('43.7.7'), { recursive: true });
		`
        );
        const result = spawnSync(process.execPath, [path.join(setupDirectory, 'cloudSandboxSetup.ts')], {
            cwd: root,
            encoding: 'utf8',
            timeout: 10_000,
            env: { ...process.env, ...headerCacheEnv(root), GITHUB_ENVIRONMENT_ID: 'environment' }
        });
        assert.deepStrictEqual(
            {
                status: result.status,
                completed: fs.existsSync(path.join(root, '.build/cloud-sandbox-setup')),
                lockRemaining: fs.existsSync(path.join(root, '.local/share/vscode-cloud-sandbox/setup.lock'))
            },
            { status: 0, completed: true, lockRemaining: false },
            result.stdout + result.stderr
        );
    });

    for (const failFirst of [false, true]) {
        void test(`concurrent sessions serialize setup and reuse success (initial failure: ${failFirst})`, async (t) => {
            const root = fixture(t);
            const setupDirectory = path.join(root, 'tools/install');
            fs.mkdirSync(path.join(root, 'build/runtimes'), { recursive: true });
            fs.writeFileSync(path.join(root, 'build/runtimes/package.json'), '{}');
            copyRepositoryFile(root, 'tools/install/cloudSandboxSetup.ts');
            copyRepositoryFile(root, 'tools/install/nativeBuildEnv.ts');
            copyRepositoryFile(root, 'tools/install/nodeGypHeaders.ts');
            copyRepositoryFile(root, 'tools/install/toolchain.ts');

            fs.writeFileSync(
                path.join(setupDirectory, 'cloudSandbox.ts'),
                `
				import fs from 'node:fs';
				export function isCloudSandbox() { return true; }
				export function prepareCloudSandbox() {
					fs.appendFileSync('calls', 'prepare\\n');
					fs.writeFileSync('mutation', 'prepare', { flag: 'wx' });
					Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
					fs.unlinkSync('mutation');
				}
				export function prepareCloudSandboxBun() { fs.appendFileSync('calls', 'bun\\n'); return process.execPath; }
				export function raiseCloudSandboxFileLimit() { fs.appendFileSync('calls', 'limit\\n'); }
			`
            );
            fs.writeFileSync(
                path.join(setupDirectory, 'preinstall.ts'),
                `
				import fs from 'node:fs';
				import { getNodeGypHeadersDirectory } from './nodeGypHeaders.ts';
				fs.appendFileSync('calls', 'headers\\n');
				fs.writeFileSync('mutation', 'headers', { flag: 'wx' });
				try {
					Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
					if (fs.existsSync('fail-once')) {
						fs.unlinkSync('fail-once');
						throw new Error('Header setup failed once');
					}
					fs.mkdirSync(getNodeGypHeadersDirectory('43.7.7'), { recursive: true });
				} finally {
					fs.unlinkSync('mutation');
				}
			`
            );
            if (failFirst) {
                fs.writeFileSync(path.join(root, 'fail-once'), '');
            }
            const options = {
                cwd: root,
                env: { ...process.env, ...headerCacheEnv(root), GITHUB_ENVIRONMENT_ID: 'environment' }
            };
            const start = () =>
                new Promise<{ code: number | null; output: string }>((resolve, reject) => {
                    const child = spawn(
                        process.execPath,
                        ['tools/install/cloudSandboxSetup.ts', '--agent-pid', String(process.pid)],
                        { ...options, timeout: 10_000 }
                    );
                    let output = '';
                    child.stdout.on('data', (data) => {
                        output += data;
                    });
                    child.stderr.on('data', (data) => {
                        output += data;
                    });
                    child.on('error', reject);
                    child.on('close', (code) => resolve({ code, output }));
                });
            const results = await Promise.all([start(), start(), start()]);
            assert.deepStrictEqual(
                results.map((result) => result.code).sort(),
                failFirst ? [0, 0, 1] : [0, 0, 0],
                results.map((result) => result.output).join('\n')
            );
            const calls = () => fs.readFileSync(path.join(root, 'calls'), 'utf8').trim().split('\n');
            const expectedSetups = failFirst ? 2 : 1;
            assert.deepStrictEqual(
                {
                    prepares: calls().filter((call) => call === 'prepare').length,
                    buns: calls().filter((call) => call === 'bun').length,
                    headers: calls().filter((call) => call === 'headers').length,
                    limits: calls().filter((call) => call === 'limit').length,
                    mutationLeft: fs.existsSync(path.join(root, 'mutation')),
                    lockLeft: fs.existsSync(path.join(root, '.local/share/vscode-cloud-sandbox/setup.lock')),
                    completed: fs.existsSync(path.join(root, '.build/cloud-sandbox-setup'))
                },
                {
                    prepares: expectedSetups,
                    buns: 3,
                    headers: expectedSetups,
                    limits: 6,
                    mutationLeft: false,
                    lockLeft: false,
                    completed: true
                }
            );

            // Changes to setup inputs or missing headers must invalidate completion.
            fs.appendFileSync(path.join(setupDirectory, 'preinstall.ts'), '\n// Changed setup input\n');
            assert.equal((await start()).code, 0);
            for (const cache of ['Library', 'local-app-data', 'cache-home']) {
                fs.rmSync(path.join(root, cache), { recursive: true, force: true });
            }
            assert.equal((await start()).code, 0);
            assert.deepStrictEqual(
                {
                    prepares: calls().filter((call) => call === 'prepare').length,
                    headers: calls().filter((call) => call === 'headers').length
                },
                { prepares: expectedSetups + 2, headers: expectedSetups + 2 }
            );

            const exited = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' });
            assert.equal(exited.status, 0, exited.stderr);
            const lockFile = path.join(root, '.local/share/vscode-cloud-sandbox/setup.lock');
            fs.writeFileSync(lockFile, exited.stdout.trim());
            const blocked = await start();
            assert.equal(blocked.code, 1);
            assert.match(blocked.output, /stale lock.*exited process/);
            assert.equal(fs.readFileSync(lockFile, 'utf8'), exited.stdout.trim());
        });
    }
});
