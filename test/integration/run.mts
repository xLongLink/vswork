/* SPDX-License-Identifier: MIT */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { electronExecutable } from '../../src/desktop/build/electronVersion.ts';
import { prepareLaunch } from '../../src/desktop/build/launch.ts';
import { ensureElectron } from '../unit/electron/run.mts';
import { baseArgs, runExtensions } from './extensions.mts';

const root = resolve(import.meta.dirname, '../..');
const extensions = join(root, 'src/extensions');
const bun = process.execPath;
const remote = process.argv[2] === '--remote';
const args = process.argv.slice(remote ? 3 : 2);
const built = process.env.INTEGRATION_TEST_ELECTRON_PATH;
const logs = join(root, '.build/logs', remote ? 'integration-tests-remote' : 'integration-tests');
const api = 'vscode-api-tests';
const proposed = '--enable-proposed-api=vscode.vscode-api-tests';

interface Suite {
    name: string;
    extension: string;
    workspace?: string;
    tests?: string;
    cli?: boolean;
}

const suites: Suite[] = [
    { name: 'api-folder', extension: api, workspace: 'testWorkspace', tests: 'singlefolder-tests' },
    { name: 'api-workspace', extension: api, workspace: 'testworkspace.code-workspace', tests: 'workspace-tests' },
    { name: 'git', extension: 'git' },
    { name: 'emmet', extension: 'emmet', workspace: 'test-workspace' },
    { name: 'markdown', extension: 'markdown-language-features', workspace: 'test-workspace', cli: true },
    { name: 'typescript', extension: 'typescript-language-features', workspace: 'test-workspace', tests: 'test/unit' },
    { name: 'ipynb', extension: 'ipynb', cli: true },
    { name: 'configuration-editing', extension: 'configuration-editing', cli: true }
];
if (!remote) {
    suites.splice(2, 0, { name: 'colorize', extension: 'vscode-colorize-tests', cli: true });
    for (const name of ['terminal-suggest', 'git-base', 'notebook-renderers', 'github-authentication']) {
        suites.push({ name, extension: name, cli: true });
    }
    for (const name of ['css', 'html', 'json']) {
        suites.push({ name, extension: `${name}-language-features` });
    }
}

function usageError(message: string): never {
    console.error(message);
    process.exit(1);
}

const positional: string[] = [];
const forwarded: string[] = [];
let onlyNode = false;
let onlyHost = remote;
let filter = '';
let grep = '';
let fileFilter = false;
let glob = false;
for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const [flag] = arg.split('=', 1);
    const value = () => {
        const text = arg.includes('=') ? arg.slice(flag.length + 1) : args[++i];
        return text || usageError(`${flag} needs a value`);
    };
    switch (flag) {
        case '--help':
        case '-h':
            console.log(`bun run ${remote ? 'test:remote [authority extensionsPath [userDataDir]]' : 'test:integration [--only-node-tests | --only-extension-host-tests] [--run file | --runGlob glob | --runList file]'} [--suite pattern,...] [--grep pattern]
Suites: ${suites.map((s) => s.name).join(', ')}`);
            process.exit(0);
        case '--only-node-tests':
            onlyNode = true;
            break;
        case '--only-extension-host-tests':
            onlyHost = true;
            break;
        case '--suite':
            filter = value();
            break;
        case '-g':
        case '-f':
        case '--grep':
            grep = value();
            forwarded.push('--grep', grep);
            break;
        case '--run':
        case '--runGlob':
        case '--runGrep':
        case '--glob':
        case '--runList':
            fileFilter = true;
            glob ||= flag !== '--runList';
            forwarded.push(flag, value());
            break;
        default:
            if (remote) positional.push(arg);
            else forwarded.push(arg);
    }
}
if (onlyNode && (onlyHost || filter)) usageError('Cannot combine --only-node-tests with extension suites');
if (onlyHost && fileFilter) usageError('File filters apply only to node integration tests');
if (positional.length === 1 || positional.length > 3) usageError('Expected authority extensionsPath [userDataDir]');

const [authority = 'vscode-remote://test+test', remotePath = pathToFileURL(extensions).pathname, userData] = positional;
const remoteRoot = authority + remotePath;
const patterns = filter.split(',').map((p) => new Bun.Glob(p.trim()));
const group = process.env.INTEGRATION_TEST_GROUP;
const selected = suites.filter(({ name, extension }) => {
    if (filter && !patterns.some((p) => p.match(name))) return false;
    if (!group || remote) return true;
    if (group === 'other') return extension !== api;
    if (extension === api) return group === 'api';
    return (
        group ===
        (['git', 'git-base', 'github-authentication', 'emmet', 'markdown', 'html'].includes(name) ? 'git' : 'colorize')
    );
});
if (!selected.length) usageError(`No suites match ${filter || group}`);

const lanes = Math.max(1, Number.parseInt(process.env.INTEGRATION_TEST_PARALLEL ?? '', 10) || 1);
const parallel = lanes > 1 && selected.length > 1;
const app = process.env.INTEGRATION_TEST_APP_NAME;
if (parallel && app && !onlyNode) usageError('INTEGRATION_TEST_APP_NAME requires serial execution');

function run(cmd: string[], env: NodeJS.ProcessEnv = process.env) {
    return Bun.spawn(cmd, { cwd: root, env, stdio: ['inherit', 'inherit', 'inherit'] }).exited;
}

async function runSuite(suite: Suite, temp: string) {
    const { name, extension, workspace, tests = 'test' } = suite;
    console.log(`\n### ${name}`);
    const folder = parallel ? join(temp, name) : temp;
    const profile = !parallel && userData ? userData : join(folder, 'user-data');
    const log = parallel ? join(logs, name) : logs;
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (grep) env.MOCHA_GREP = grep;
    if (built) {
        env.VSCODE_CLI = '1';
        env.ELECTRON_ENABLE_LOGGING = '1';
    }
    if (remote) {
        env.REMOTE_VSCODE = remoteRoot;
        env.TESTRESOLVER_DATA_FOLDER = join(folder, 'server-data');
        env.TESTRESOLVER_LOGS_FOLDER = join(log, 'server');
        mkdirSync(env.TESTRESOLVER_DATA_FOLDER, { recursive: true });
        if (env.VSCODE_REMOTE_SERVER_PATH)
            env.TESTRESOLVER_INSTALL_BUILTIN_EXTENSION = 'ms-vscode.vscode-smoketest-check';
    } else {
        mkdirSync(join(profile, 'User'), { recursive: true });
        writeFileSync(
            join(profile, 'User/settings.json'),
            JSON.stringify({ 'chat.notifyWindowOnConfirmation': 'off', 'chat.notifyWindowOnResponseReceived': 'off' })
        );
    }
    const launch = [...baseArgs, `--logsPath=${log}`, `--user-data-dir=${profile}`];
    if (!remote) launch.push('--disable-extensions');
    if (remote && process.platform === 'win32') launch.push('--disable-inspect');
    if (remote && built)
        launch.push(`--extensions-dir=${remotePath}`, '--enable-proposed-api=vscode.vscode-test-resolver', proposed);

    if (!remote && suite.cli) {
        const cli = ['-l', extension];
        if (name === 'terminal-suggest') cli.push(proposed);
        if (grep) cli.push('--grep', grep);
        return runExtensions(cli, launch, env);
    }
    if (name === 'css' || name === 'html') return run([bun, 'test/integration/languageServer.ts', name], env);
    if (name === 'json') {
        const cmd = [electronExecutable(), join(extensions, extension, 'client/out/test/index.js')];
        if (forwarded.includes('--build')) cmd.push('--build');
        return run(cmd, { ...env, VSCODE_DEV: '1', ELECTRON_RUN_AS_NODE: '1' });
    }

    const dev = `${remote ? remoteRoot : extensions}/${extension}`;
    const target = workspace ? `${dev}/${workspace}` : mkdtempSync(join(temp, 'workspace-'));
    let location = target;
    if (remote) {
        const uri = workspace ? target : authority + pathToFileURL(target).pathname;
        location = `--${name === 'api-workspace' ? 'file' : 'folder'}-uri=${uri}`;
    } else if (extension === api) launch.push(proposed);
    const cmd = built ? [built] : [bun, 'src/desktop/build/dev.ts'];
    return run(
        [...cmd, location, `--extensionDevelopmentPath=${dev}`, `--extensionTestsPath=${dev}/out/${tests}`, ...launch],
        env
    );
}

async function main() {
    if (!onlyHost && !filter) {
        if (!glob) forwarded.unshift('--runGlob', '**/*.integrationTest.js');
        const code = await run([bun, 'test/unit/electron/run.mts', ...forwarded]);
        if (code || onlyNode || fileFilter) return code;
    }
    if (remote && !positional.length) {
        const code = await run([bun, 'run', '--cwd', 'src/server', 'node']);
        if (code) return code;
    }
    if (!built && (parallel || (!remote && selected.some((s) => s.cli)))) {
        await prepareLaunch('cli');
        process.env.VSCODE_SKIP_PRELAUNCH = '1';
    } else if (selected.some((s) => s.name === 'json')) {
        await ensureElectron();
    }
    const temp = mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : realpathSync.native(tmpdir()), 'vs-it-'));
    let failure = 0;
    async function execute(s: Suite) {
        const code = await runSuite(s, temp).catch((error) => {
            console.error(error);
            return 1;
        });
        if (code) {
            failure ||= code;
            const prefix = process.env.GITHUB_ACTIONS ? '::error::' : '';
            console.error(`${prefix}Integration suite ${s.name} failed with exit code ${code}`);
        } else if (app && process.platform !== 'win32') {
            await run(['killall', app]).catch(() => {});
        }
    }
    try {
        // API suites share fixtures and need an idle host for their timing assertions.
        for (const s of selected) {
            if (parallel && s.extension !== api) continue;
            await execute(s);
            if (failure && !parallel) return failure;
        }
        if (parallel) {
            const queue = selected.filter((s) => s.extension !== api).values();
            await Promise.all(
                Array.from({ length: Math.min(lanes, selected.length) }, async () => {
                    for (const s of queue) await execute(s);
                })
            );
        }
        return failure;
    } finally {
        try {
            rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
        } catch (error) {
            console.warn(`Cannot remove ${temp}: ${String(error)}`);
        }
    }
}

process.exitCode = await main();
