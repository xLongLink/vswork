/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { mkdtempSync, promises, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseArgs, promisify } from 'node:util';
import * as path from 'path';
import * as url from 'url';

import * as playwright from '@playwright/test';
import kill from 'tree-kill';
import { URI } from 'vscode-uri';

const root = path.join(__dirname, '..', '..', '..', '..');
const logsPath = path.join(root, '.build', 'logs', 'integration-tests-browser');

// Set once the tests finished and the runner stops the server itself; any other server exit fails the run.
let serverStopRequested = false;

const { values: args } = parseArgs({
    strict: false,
    options: {
        workspacePath: { type: 'string' },
        extensionDevelopmentPath: { type: 'string' },
        extensionTestsPath: { type: 'string' },
        browser: { type: 'string', default: 'chromium' },
        help: { type: 'boolean', short: 'h' },
        debug: { type: 'boolean' }
    }
});

const { workspacePath, extensionDevelopmentPath, extensionTestsPath, browser } = args;
if (
    args.help === true ||
    args.help === 'true' ||
    typeof workspacePath !== 'string' ||
    typeof extensionDevelopmentPath !== 'string' ||
    typeof extensionTestsPath !== 'string' ||
    typeof browser !== 'string'
) {
    console.error(`Integration test runner for VS Code in the browser
	Usage: bun test/integration/browser/src/index.ts [options]

	--workspacePath <path>             Path to the workspace (folder or *.code-workspace file) to open in the test
	--extensionDevelopmentPath <path>  Path to the extension to test
	--extensionTestsPath <path>        Path to the extension tests
	--browser <browser>                Browser in which integration tests should run. separate the channel with a dash, e.g. 'chromium-msedge' or 'chromium-chrome'
	--debug                            Do not run browsers headless
	--help                             Print this help message
	`);

    process.exit(1);
}

const debug = args.debug === true || args.debug === 'true';
const testWorkspacePath = URI.file(path.resolve(workspacePath)).path;
const extensionPath = URI.file(path.resolve(extensionDevelopmentPath)).path;
const testsPath = URI.file(path.resolve(extensionTestsPath)).path;
const width = 1440;
const height = 900;

type BrowserType = 'chromium' | 'firefox' | 'webkit';

async function runTestsInBrowser(
    browserType: BrowserType,
    browserChannel: string | undefined,
    endpoint: URL,
    server: cp.ChildProcess,
    serverFamily: string | undefined
): Promise<void> {
    // The server listens on only one loopback address for `localhost` (::1 on Windows), but Firefox tries 127.0.0.1
    // first. Each new connection then waits for a refused IPv4 attempt (about 2 s on Windows) and can fail outright
    // with NS_ERROR_CONNECTION_REFUSED, so make Firefox try the family the server bound first.
    const firefoxUserPrefs =
        browserType === 'firefox' && serverFamily ? { 'network.dns.preferIPv6': serverFamily === 'IPv6' } : undefined;
    const browser = await playwright[browserType].launch({
        headless: !debug,
        channel: browserChannel,
        firefoxUserPrefs
    });
    const context = await browser.newContext();

    const page = await context.newPage();
    await page.setViewportSize({ width, height });

    page.on('pageerror', (error) => console.error(`Playwright ERROR: page error: ${error}`));
    page.on('crash', (_page) => console.error('Playwright ERROR: page crash'));
    page.on('response', (response) => {
        if (response.status() >= 400) {
            console.error(`Playwright ERROR: HTTP status ${response.status()} for ${response.url()}`);
        }
    });
    page.on('console', async (msg) => {
        try {
            if (msg.type() === 'error' || msg.type() === 'warning') {
                consoleLogFn(msg)(
                    msg.text(),
                    await Promise.all(msg.args().map((arg): Promise<unknown> => arg.jsonValue()))
                );
            }
        } catch (err) {
            console.error('Error logging console', err);
        }
    });
    page.on('requestfailed', (e) => {
        console.error('Request Failed', e.url(), e.failure()?.errorText);
    });

    await page.exposeFunction('codeAutomationLog', (type: string, args: unknown[]) => {
        switch (type) {
            case 'trace':
            case 'debug':
            case 'info':
            case 'warn':
            case 'error':
            case 'log':
                console[type](...args);
                break;
            default:
                throw new Error(`Unexpected automation log level: ${type}`);
        }
    });

    await page.exposeFunction(
        'codeAutomationExit',
        async (code: number, logs: Array<{ readonly relativePath: string; readonly contents: string }>) => {
            try {
                for (const log of logs) {
                    const absoluteLogsPath = path.join(logsPath, log.relativePath);

                    await promises.mkdir(path.dirname(absoluteLogsPath), { recursive: true });
                    await promises.writeFile(absoluteLogsPath, log.contents);
                }
            } catch (error) {
                console.error(`Error saving web client logs (${String(error)})`);
            }

            if (debug) {
                return;
            }

            try {
                await browser.close();
            } catch (error) {
                console.error(`Error when closing browser: ${String(error)}`);
            }

            try {
                serverStopRequested = true;
                await promisify(kill)(server.pid!);
            } catch (error) {
                console.error(`Error when killing server process tree (pid: ${server.pid}): ${String(error)}`);
            }

            process.exit(code);
        }
    );

    const host = endpoint.host;
    const protocol = 'vscode-remote';

    const testExtensionUri = url.format({ pathname: extensionPath, protocol, host, slashes: true });
    const testFilesUri = url.format({ pathname: testsPath, protocol, host, slashes: true });

    const payloadParam = `[["extensionDevelopmentPath","${testExtensionUri}"],["extensionTestsPath","${testFilesUri}"],["enableProposedApi",""],["webviewExternalEndpointCommit","ef65ac1ba57f57f2a3961bfe94aa20481caca4c6"],["skipWelcome","true"]]`;

    const targetUrl =
        path.extname(testWorkspacePath) === '.code-workspace'
            ? `${endpoint.href}&workspace=${testWorkspacePath}&payload=${payloadParam}`
            : `${endpoint.href}&folder=${testWorkspacePath}&payload=${payloadParam}`;

    // The server prints "Web UI available at" before its HTTP listener is fully ready to
    // accept connections on some platforms (notably Windows + Firefox). Retry the initial
    // navigation a few times on connection-refused errors to avoid spurious test failures.
    await gotoWithRetry(page, targetUrl);
}

async function gotoWithRetry(page: playwright.Page, targetUrl: string): Promise<void> {
    const maxAttempts = 5;
    for (let attempt = 1; ; attempt++) {
        try {
            await page.goto(targetUrl);
            return;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const isConnectionRefused = /NS_ERROR_CONNECTION_REFUSED|net::ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(
                message
            );
            if (!isConnectionRefused || attempt >= maxAttempts) {
                throw error;
            }
            const delayMs = 500 * attempt;
            console.log(
                `page.goto failed with connection refused (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms...`
            );
            await new Promise((resolve) => {
                setTimeout(resolve, delayMs);
            });
        }
    }
}

function consoleLogFn(msg: playwright.ConsoleMessage) {
    const type = msg.type();
    if (typeof console[type as keyof Console] === 'function') {
        return (console[type as keyof Console] as typeof console.log).bind(console);
    }

    if (type === 'warning') {
        return console.warn;
    }

    return console.log;
}

async function launchServer(
    browserType: BrowserType,
    browserChannel: string | undefined
): Promise<{ endpoint: URL; server: cp.ChildProcess; serverFamily: string | undefined }> {
    // Ensure a tmp user-data-dir is used for the tests
    const testDataPath = mkdtempSync(path.join(tmpdir(), 't'));
    process.once('exit', () => rmSync(testDataPath, { recursive: true, force: true, maxRetries: 3 }));

    const userDataDir = path.join(testDataPath, 'd');

    const env = {
        VSCODE_BROWSER: browserChannel ? `${browserType}-${browserChannel}` : browserType,
        // The server records why it exits in server-exit-diagnostics.log in its logs directory.
        VSCODE_SERVER_EXIT_DIAGNOSTICS: '1',
        ...process.env
    };

    const serverArgs = [
        '--enable-proposed-api',
        '--disable-telemetry',
        '--disable-experiments',
        '--server-data-dir',
        userDataDir,
        '--accept-server-license-terms',
        '--disable-workspace-trust',
        '--enable-smoke-test-driver',
        '--force-disable-user-env'
    ];

    let serverLocation: string;
    if (process.env.VSCODE_REMOTE_SERVER_PATH) {
        const product: unknown = require(path.join(process.env.VSCODE_REMOTE_SERVER_PATH, 'product.json'));
        if (
            !product ||
            typeof product !== 'object' ||
            !('serverApplicationName' in product) ||
            typeof product.serverApplicationName !== 'string'
        ) {
            throw new Error('Missing serverApplicationName in product.json');
        }
        const { serverApplicationName } = product;
        serverLocation = path.join(
            process.env.VSCODE_REMOTE_SERVER_PATH,
            'bin',
            `${serverApplicationName}${process.platform === 'win32' ? '.cmd' : ''}`
        );

        if (debug) {
            console.log(`Starting built server from '${serverLocation}'`);
        }
    } else {
        serverLocation = 'bun';
        serverArgs.unshift(path.join(root, 'api/server/build/dev.mts'));
        process.env.VSCODE_DEV = '1';

        if (debug) {
            console.log(`Starting server out of sources from '${serverArgs[0]}'`);
        }
    }

    const serverLogsPath = path.join(logsPath, 'server');
    console.log(`Storing log files into '${serverLogsPath}'`);
    serverArgs.push('--logsPath', serverLogsPath);

    const maxServerStderr = 8 * 1024;
    let serverStderr = '';

    const stdio: cp.StdioOptions = debug ? 'pipe' : ['ignore', 'pipe', 'pipe'];
    const shell = !!process.env.VSCODE_REMOTE_SERVER_PATH && process.platform === 'win32';
    const serverProcess = cp.spawn(serverLocation, serverArgs, { env, stdio, shell });

    if (debug) {
        serverProcess.stderr!.on('data', (error) => console.log(`Server stderr: ${error}`));
        serverProcess.stdout!.on('data', (data) => console.log(`Server stdout: ${data}`));
    } else {
        serverProcess.stderr!.on('data', (data: Buffer) => {
            serverStderr = (serverStderr + data.toString()).slice(-maxServerStderr);
        });
    }

    // Without this, a server that dies during a run leaves the page waiting for it until the CI step times out.
    serverProcess.on('exit', (code, signal) => {
        (async () => {
            if (!serverStopRequested) {
                // The last stderr output can arrive after 'exit'. Wait for the pipe to close, but not for long: a process the
                // server started can keep it open.
                if (serverProcess.stderr && !serverProcess.stderr.closed) {
                    const stderr = serverProcess.stderr;
                    await new Promise<void>((resolve) => {
                        const timer = setTimeout(resolve, 2000);
                        stderr.once('close', () => {
                            clearTimeout(timer);
                            resolve();
                        });
                    });
                }
                console.error(
                    `Server exited unexpectedly (code: ${code}, signal: ${signal}). See server-exit-diagnostics.log in '${serverLogsPath}'.`
                );
                if (serverStderr) {
                    console.error(`Last server stderr output:\n${serverStderr}`);
                }
                process.exit(1);
            }
        })().catch((error) => {
            console.error(error);
            process.exit(1);
        });
    });

    process.on('exit', () => serverProcess.kill());
    process.on('SIGINT', () => {
        serverProcess.kill();
        process.exit(128 + 2); // https://nodejs.org/docs/v14.16.0/api/process.html#process_signal_events
    });
    process.on('SIGTERM', () => {
        serverProcess.kill();
        process.exit(128 + 15); // https://nodejs.org/docs/v14.16.0/api/process.html#process_signal_events
    });

    return new Promise((c) => {
        // Both lines can be split across stdout chunks, so match them on the output so far.
        let output: string | undefined = '';
        serverProcess.stdout!.on('data', (data: Buffer) => {
            if (output === undefined) {
                return;
            }
            output += data.toString('ascii');
            const matches = output.match(/Web UI available at (.+)\r?\n/);
            if (matches !== null) {
                // Printed by server-main.ts when it starts listening, before the Web UI line.
                const serverFamily = output.match(/Server bound to .+ \((IPv4|IPv6)\)/)?.[1];
                output = undefined;
                c({ endpoint: new URL(matches[1].trim()), server: serverProcess, serverFamily });
            }
        });
    });
}

const [browserType, browserChannel] = browser.split('-');
if (browserType !== 'chromium' && browserType !== 'firefox' && browserType !== 'webkit') {
    throw new Error(`Unknown browser: ${browserType}`);
}
launchServer(browserType, browserChannel).then(
    async ({ endpoint, server, serverFamily }) => {
        return runTestsInBrowser(browserType, browserChannel, endpoint, server, serverFamily);
    },
    (error) => {
        console.error(error);
        process.exit(1);
    }
);
