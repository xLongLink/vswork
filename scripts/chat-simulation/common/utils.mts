/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Shared utilities for chat performance benchmarks and leak checks.
 *
 * Platform: macOS and Linux only. Windows is not supported — several
 * utilities (`sqlite3`, `pkill`) are Unix-specific.
 */

import { execSync, execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import product from '../../../product.json' with { type: 'json' };

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
const DATA_DIR = path.join(ROOT, '.chat-simulation-data');

// -- Config loading ----------------------------------------------------------

function stripJsoncComments(text: string) { return text.replace(/\/\/.*/g, '').replace(/\/\*[\s\S]*?\*\//g, ''); }

/**
 * Load a namespaced section from config.jsonc.
 */
function loadConfig(section: string) {
	const raw = fs.readFileSync(path.join(import.meta.dirname, '..', 'config.jsonc'), 'utf-8');
	const config = JSON.parse(stripJsoncComments(raw));
	return config[section] ?? {};
}

// -- Electron path resolution ------------------------------------------------

/**
 * Derive the VS Code repo root from an Electron executable path.
 * Dev builds live at `<repo>/.build/electron/<app>/`, so we walk up
 * from the path to find the directory containing `.build`.
 * Returns `undefined` if the path doesn't look like a dev build.
 */
function getRepoRoot(electronPath: string) {
	const buildIdx = electronPath.indexOf(`${path.sep}.build${path.sep}`);
	if (buildIdx === -1) {
		// Also check for posix separators (path may be user-supplied)
		const posixIdx = electronPath.indexOf('/.build/');
		if (posixIdx === -1) { return undefined; }
		return electronPath.slice(0, posixIdx);
	}
	return electronPath.slice(0, buildIdx);
}

function getElectronPath() {
	if (process.platform === 'darwin') {
		return path.join(ROOT, '.build', 'electron', `${product.nameLong}.app`, 'Contents', 'MacOS', product.nameShort);
	} else if (process.platform === 'linux') {
		return path.join(ROOT, '.build', 'electron', product.applicationName);
	} else {
		return path.join(ROOT, '.build', 'electron', `${product.nameShort}.exe`);
	}
}

/**
 * Returns true if the string looks like a VS Code version or commit hash
 * rather than a file path.
 */
function isVersionString(value: string) {
	if (value === 'insiders' || value === 'stable') { return true; }
	if (/^\d+\.\d+\.\d+/.test(value)) { return true; }
	if (/^[0-9a-f]{7,40}$/.test(value)) { return true; }
	return false;
}

/**
 * Get the built-in extensions directory for a VS Code executable.
 */
function getBuiltinExtensionsDir(exePath: string) {
	if (process.platform === 'darwin') {
		const appDir = exePath.split('/Contents/')[0];
		return path.join(appDir, 'Contents', 'Resources', 'app', 'extensions');
	} else if (process.platform === 'linux') {
		return path.join(path.dirname(exePath), 'resources', 'app', 'extensions');
	} else {
		return path.join(path.dirname(exePath), 'resources', 'app', 'extensions');
	}
}

/**
 * Resolve a build arg to an executable path.
 * Version strings are downloaded via @vscode/test-electron.
 */
async function resolveBuild(buildArg: string | undefined) {
	if (!buildArg) {
		return getElectronPath();
	}
	if (isVersionString(buildArg)) {
		console.log(`[chat-simulation] Downloading VS Code ${buildArg}...`);
		const { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } = await import('@vscode/test-electron');
		const exePath = await downloadAndUnzipVSCode(buildArg);
		console.log(`[chat-simulation] Downloaded: ${exePath}`);

		// Check if copilot is already bundled as a built-in extension
		// (recent Insiders/Stable builds ship it in the app's extensions/ dir).
		const builtinExtDir = getBuiltinExtensionsDir(exePath);
		const hasCopilotBuiltin = builtinExtDir && fs.existsSync(builtinExtDir)
			&& fs.readdirSync(builtinExtDir).some(e => e === 'copilot');

		if (hasCopilotBuiltin) {
			console.log(`[chat-simulation] Copilot is bundled as a built-in extension`);
		} else {
			// Install copilot-chat from the marketplace into our shared
			// extensions dir so it's available when we launch with
			// --extensions-dir=DATA_DIR/extensions.
			const extDir = path.join(DATA_DIR, 'extensions');
			fs.mkdirSync(extDir, { recursive: true });
			const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(exePath);
			const extId = 'GitHub.copilot-chat';
			console.log(`[chat-simulation] Installing ${extId} into ${extDir}...`);
			const result = spawnSync(cli, [...cliArgs, '--extensions-dir', extDir, '--install-extension', extId], {
				encoding: 'utf-8',
				stdio: 'pipe',
				shell: process.platform === 'win32',
				timeout: 120_000,
			});
			if (result.status !== 0) {
				console.warn(`[chat-simulation] Extension install exited with ${result.status}: ${(result.stderr || '').substring(0, 500)}`);
			} else {
				console.log(`[chat-simulation] ${extId} installed`);
			}
		}

		return exePath;
	}
	return path.resolve(buildArg);
}

// -- Storage pre-seeding -----------------------------------------------------

/**
 * Pre-seed the VS Code storage database to prevent the
 * BuiltinChatExtensionEnablementMigration from disabling the copilot
 * extension on fresh user data directories.
 *
 * Requires `sqlite3` on PATH (pre-installed on macOS and Ubuntu).
 */
function preseedStorage(userDataDir: string) {
	const globalStorageDir = path.join(userDataDir, 'User', 'globalStorage');
	fs.mkdirSync(globalStorageDir, { recursive: true });
	const dbPath = path.join(globalStorageDir, 'state.vscdb');
	const sql = [
		'CREATE TABLE IF NOT EXISTS ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);',
		'INSERT INTO ItemTable (key, value) VALUES (\'builtinChatExtensionEnablementMigration\', \'true\');',
		'INSERT INTO ItemTable (key, value) VALUES (\'chat.tools.global.autoApprove.optIn\', \'true\');',
	].join(' ');
	execFileSync('sqlite3', [dbPath, sql]);
}

// -- Launch helpers ----------------------------------------------------------

/**
 * Build the environment variables for launching VS Code with the mock server.
 */
function buildEnv(mockServer: { url: string }, { isDevBuild = true } = {}) {
	const env: NodeJS.ProcessEnv = {
		...process.env,
		ELECTRON_ENABLE_LOGGING: '1',
		IS_SCENARIO_AUTOMATION: '1',
		GITHUB_PAT: 'perf-benchmark-fake-pat',
		VSCODE_COPILOT_CHAT_TOKEN: Buffer.from(JSON.stringify({
			token: 'perf-benchmark-fake-token',
			expires_at: Math.floor(Date.now() / 1000) + 3600,
			refresh_in: 1800,
			sku: 'free_limited_copilot',
			individual: true,
			isNoAuthUser: true,
			copilot_plan: 'free',
			organization_login_list: [],
			endpoints: { api: mockServer.url, proxy: mockServer.url },
		})).toString('base64'),
	};
	// Dev-only flags — these tell Electron to load the app from source (out/)
	// instead of the packaged app. Setting them on a stable build causes it
	// to fail to show a window.
	if (isDevBuild) {
		env.NODE_ENV = 'development';
		env.VSCODE_DEV = '1';
		env.VSCODE_CLI = '1';
	}
	return env;
}

/**
 * Build the default VS Code launch args.
 */
function buildArgs(userDataDir: string, extDir: string, logsDir: string, { isDevBuild = true, extHostInspectPort = 0, traceFile = '', appRoot = ROOT, gcObjectStats = false } = {}) {
	// Chromium switches must come BEFORE the app path (ROOT) — Chromium
	// only processes switches that precede the first non-switch argument.
	const chromiumFlags = [];
	if (traceFile) {
		// IMPORTANT: `disabled-by-default-v8.gc_stats` is intentionally OFF by
		// default. It makes V8 run GC_OBJECT_DUMP_STATISTICS (a full per-type
		// heap object dump) on every major GC, inflating a ~15ms GC pause to
		// ~550ms. When such a GC lands in the measured request window it
		// corrupts timeToFirstToken (bimodal ~250ms vs ~900ms). `v8.gc` +
		// `disabled-by-default-v8.gc` still provide the GC events we count.
		// Opt in via `--gc-object-stats` only for deliberate GC deep-dives
		// (never for timing runs), accepting that timings become unreliable.
		const gcCategories = gcObjectStats
			? 'v8.gc,disabled-by-default-v8.gc,disabled-by-default-v8.gc_stats'
			: 'v8.gc,disabled-by-default-v8.gc';
		chromiumFlags.push(`--enable-tracing=${gcCategories},devtools.timeline,blink.user_timing`);
		chromiumFlags.push(`--trace-startup-file=${traceFile}`);
		chromiumFlags.push(`--enable-tracing-format=json`);
	}
	const args = [
		...chromiumFlags,
		appRoot,
		'--skip-release-notes',
		'--skip-welcome',
		'--disable-telemetry',
		'--disable-updates',
		'--disable-workspace-trust',
		`--user-data-dir=${userDataDir}`,
		`--extensions-dir=${extDir}`,
		`--logsPath=${logsDir}`,
		'--enable-smoke-test-driver',
		'--disable-extensions',
	];
	// vscode-api-tests only exists in the dev build
	if (isDevBuild) {
		args.push('--disable-extension=vscode.vscode-api-tests');
	}
	if (process.platform !== 'darwin') {
		args.push('--disable-gpu');
	}
	if (process.env.CI && process.platform === 'linux') {
		args.push('--no-sandbox');
	}
	// Enable extension host inspector for profiling/heap snapshots
	if (extHostInspectPort > 0) {
		args.push(`--inspect-extensions=${extHostInspectPort}`);
	}
	return args;
}

/**
 * Write VS Code settings that point the copilot extension at the mock server.
 */
function writeSettings(userDataDir: string, mockServer: { url: string }, overrides?: Record<string, unknown>) {
	const settingsDir = path.join(userDataDir, 'User');
	fs.mkdirSync(settingsDir, { recursive: true });
	fs.writeFileSync(path.join(settingsDir, 'settings.json'), JSON.stringify({
		'github.copilot.advanced.debug.overrideProxyUrl': mockServer.url,
		'github.copilot.advanced.debug.overrideCapiUrl': mockServer.url,
		'chat.allowAnonymousAccess': true,
		// Disable MCP servers — they start async and add unpredictable
		// delay that pollutes perf measurements.
		'chat.mcp.discovery.enabled': false,
		'chat.mcp.enabled': false,
		'github.copilot.chat.githubMcpServer.enabled': false,
		'github.copilot.chat.cli.mcp.enabled': false,
		// Auto-approve all tool invocations (YOLO mode) so tool call
		// scenarios don't block on confirmation dialogs.
		'chat.tools.global.autoApprove': true,
		...overrides,
	}, null, '\t'));
}

/**
 * Prepare a fresh run directory (clean, create, preseed, write settings).
 */
function prepareRunDir(runId: string, mockServer: { url: string }, settingsOverrides?: Record<string, unknown>) {
	const tmpBase = path.join(os.tmpdir(), 'vscode-chat-simulation');
	const userDataDir = path.join(tmpBase, `run-${runId}`);
	const extDir = path.join(DATA_DIR, 'extensions');
	const logsDir = path.join(tmpBase, 'logs', `run-${runId}`);
	fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 500 });
	fs.mkdirSync(userDataDir, { recursive: true });
	fs.mkdirSync(extDir, { recursive: true });
	fs.mkdirSync(logsDir, { recursive: true });
	preseedStorage(userDataDir);
	writeSettings(userDataDir, mockServer, settingsOverrides);
	return { userDataDir, extDir, logsDir };
}

// -- VS Code launch via CDP --------------------------------------------------

// -- Extension host inspector ------------------------------------------------

let nextExtHostPort = 29222;

function getNextExtHostInspectPort() {
	return nextExtHostPort++;
}

/**
 * Connect to the extension host's Node inspector via WebSocket.
 * The extension host must be started with `--inspect-extensions=<port>`.
 */
async function connectToExtHostInspector(port: number, opts: { verbose?: boolean; timeoutMs?: number } = {}) {
	const { verbose = false, timeoutMs = 30_000 } = opts;

	// Wait for the inspector endpoint to be available
	const deadline = Date.now() + timeoutMs;
	let wsUrl: string | undefined;
	while (Date.now() < deadline) {
		try {
			const targets = await getJson(`http://127.0.0.1:${port}/json`);
			if (targets.length > 0 && targets[0].webSocketDebuggerUrl) {
				wsUrl = targets[0].webSocketDebuggerUrl;
				break;
			}
		} catch { }
		await new Promise(r => setTimeout(r, 500));
	}
	if (!wsUrl) {
		throw new Error(`Timed out waiting for extension host inspector on port ${port}`);
	}

	if (verbose) {
		console.log(`  [ext-host] Connected to inspector: ${wsUrl}`);
	}

	const ws = new WebSocket(wsUrl);
	await new Promise<void>((resolve, reject) => {
		ws.once('open', resolve);
		ws.once('error', reject);
	});

	let msgId = 1;
	const pending = new Map<number, { timer: NodeJS.Timeout; resolve: (value: unknown) => void; reject: (error: Error) => void }>();
	const eventListeners = new Map<string, ((params: unknown) => void)[]>();

	ws.on('message', (data) => {
		const msg = JSON.parse(data.toString());
		if (msg.id !== undefined) {
			const p = pending.get(msg.id);
			if (p) {
				clearTimeout(p.timer);
				pending.delete(msg.id);
				if (msg.error) { p.reject(new Error(msg.error.message)); }
				else { p.resolve(msg.result); }
			}
		} else if (msg.method) {
			const listeners = eventListeners.get(msg.method) || [];
			for (const listener of listeners) { listener(msg.params); }
		}
	});

	ws.on('close', () => {
		for (const request of pending.values()) {
			clearTimeout(request.timer);
			request.reject(new Error('Inspector connection closed'));
		}
		pending.clear();
	});

	return {
		port,
		send(method: string, params?: unknown) {
			return new Promise((resolve, reject) => {
				const id = msgId++;
				const message = JSON.stringify({ id, method, params });
				const timer = setTimeout(() => {
					pending.delete(id);
					reject(new Error(`Inspector call timed out: ${method}`));
				}, 30_000);
				pending.set(id, { timer, resolve, reject });
				ws.send(message);
			});
		},
		on(event: string, listener: (params: unknown) => void) {
			const list = eventListeners.get(event) || [];
			list.push(listener);
			eventListeners.set(event, list);
		},
		close() {
			ws.close();
		},
	};
}

/**
 * Fetch JSON from a URL. Used to probe the CDP endpoint.
 */
async function getJson(url: string) {
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error('CDP request failed: ' + response.status);
	}
	return response.json();
}

/**
 * Wait until VS Code exposes its CDP endpoint.
 */
async function waitForCDP(port: number, timeoutMs: number = 60_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			await getJson(`http://127.0.0.1:${port}/json/version`);
			return;
		} catch {
			await new Promise(r => setTimeout(r, 500));
		}
	}
	throw new Error(`Timed out waiting for CDP on port ${port}`);
}

/**
 * Find the workbench page among all CDP pages.
 * For dev builds this checks for `globalThis.driver` (smoke-test driver).
 * For stable builds it checks for `.monaco-workbench` in the DOM.
 */
async function findWorkbenchPage(browser: import('@playwright/test').Browser, timeoutMs: number = 60_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const pages = browser.contexts().flatMap(ctx => ctx.pages());
		for (const page of pages) {
			const hasWorkbench = await page.evaluate(() =>
				// @ts-ignore
				!!globalThis.driver?.whenWorkbenchRestored || !!document.querySelector('.monaco-workbench')
			).catch(() => false);
			if (hasWorkbench) {
				return page;
			}
		}
		await new Promise(r => setTimeout(r, 500));
	}
	throw new Error('Timed out waiting for the workbench page');
}

let nextPort = 19222;

/**
 * Launch VS Code via child_process and connect via CDP.
 * Works with dev builds, insiders, and stable releases.
 */
async function launchVSCode(executable: string, launchArgs: string[], env: NodeJS.ProcessEnv, opts: { verbose?: boolean } = {}) {
	const { chromium } = await import('@playwright/test');
	const port = nextPort++;

	const args = [`--remote-debugging-port=${port}`, ...launchArgs];
	const isShell = process.platform === 'win32';

	if (opts.verbose) {
		console.log(`  [launch] ${executable} ${args.slice(0, 3).join(' ')} ... (port ${port})`);
	}

	const child = spawn(executable, args, {
		cwd: ROOT,
		env,
		shell: isShell,
		stdio: opts.verbose ? 'inherit' : ['ignore', 'ignore', 'ignore'],
	});

	// Track early exit
	let exitError: Error | undefined;
	child.once('exit', (code, signal) => {
		if (!exitError) {
			exitError = new Error(`VS Code exited before CDP connected (code=${code} signal=${signal})`);
		}
	});

	// Wait for CDP
	try {
		await waitForCDP(port);
	} catch (e) {
		if (exitError) { throw exitError; }
		throw e;
	}

	const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
	const page = await findWorkbenchPage(browser);

	return {
		page,
		browser,
		close: async () => {
			// Trigger app.quit() so Chromium flushes trace buffers and
			// writes --trace-startup-file. Using Cmd+Q / Alt+F4 triggers
			// the full Electron quit lifecycle including trace flush.
			// window.close() only closes the BrowserWindow without
			// triggering app-level quit.
			try {
				const quitKey = process.platform === 'darwin' ? 'Meta+KeyQ' : 'Alt+F4';
				await page.keyboard.press(quitKey);
			} catch {
				// Page may already be closed
			}
			const pid = child.pid;
			// Wait for graceful exit (up to 30s for trace flush)
			await new Promise<void>(resolve => {
				const timer = setTimeout(() => {
					if (pid) {
						try { execSync(`pkill -9 -P ${pid}`, { stdio: 'ignore' }); }
						catch { }
					}
					child.kill('SIGKILL');
					resolve(undefined);
				}, 30_000);
				child.once('exit', () => { clearTimeout(timer); resolve(undefined); });
			});
			// Disconnect CDP after the process has exited
			await browser.close().catch(() => { });
			// Kill crashpad handler — it self-daemonizes and outlives the
			// parent. Wait briefly for it to detach, then kill by pattern.
			await new Promise(r => setTimeout(r, 500));
			try { execSync('pkill -9 -f crashpad_handler.*vscode-chat-simulation', { stdio: 'ignore' }); }
			catch { }
		},
	};
}

// -- Statistics --------------------------------------------------------------

function median(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Remove outliers using IQR method.
 */
function removeOutliers(values: number[]) {
	if (values.length < 4) { return values; }
	const sorted = [...values].sort((a, b) => a - b);
	const q1 = sorted[Math.floor(sorted.length * 0.25)];
	const q3 = sorted[Math.floor(sorted.length * 0.75)];
	const iqr = q3 - q1;
	const lo = q1 - 1.5 * iqr;
	const hi = q3 + 1.5 * iqr;
	return sorted.filter(v => v >= lo && v <= hi);
}

/**
 * Regularized incomplete beta function I_x(a, b) via continued fraction.
 * Used for computing t-distribution CDF / p-values.
 */
function betaIncomplete(x: number, a: number, b: number): number {
	if (x <= 0) { return 0; }
	if (x >= 1) { return 1; }
	// Use symmetry relation when x > (a+1)/(a+b+2) for better convergence
	if (x > (a + 1) / (a + b + 2)) {
		return 1 - betaIncomplete(1 - x, b, a);
	}
	// Log-beta via Stirling: lnBeta(a,b) = lnGamma(a)+lnGamma(b)-lnGamma(a+b)
	const lnBeta = lnGamma(a) + lnGamma(b) - lnGamma(a + b);
	const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lnBeta) / a;
	// Lentz's continued fraction
	const maxIter = 200;
	const eps = 1e-14;
	let c = 1, d = 1 - (a + b) * x / (a + 1);
	if (Math.abs(d) < eps) { d = eps; }
	d = 1 / d;
	let result = d;
	for (let m = 1; m <= maxIter; m++) {
		// Even step
		let num = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
		d = 1 + num * d; if (Math.abs(d) < eps) { d = eps; } d = 1 / d;
		c = 1 + num / c; if (Math.abs(c) < eps) { c = eps; }
		result *= d * c;
		// Odd step
		num = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
		d = 1 + num * d; if (Math.abs(d) < eps) { d = eps; } d = 1 / d;
		c = 1 + num / c; if (Math.abs(c) < eps) { c = eps; }
		const delta = d * c;
		result *= delta;
		if (Math.abs(delta - 1) < eps) { break; }
	}
	return front * result;
}

/**
 * Log-gamma via Lanczos approximation.
 */
function lnGamma(z: number): number {
	const g = 7;
	const coef = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
		771.32342877765313, -176.61502916214059, 12.507343278686905,
		-0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
	if (z < 0.5) {
		return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
	}
	z -= 1;
	let x = coef[0];
	for (let i = 1; i < g + 2; i++) { x += coef[i] / (z + i); }
	const t = z + g + 0.5;
	return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Two-tailed p-value from t-distribution.
 */
function tDistPValue(t: number, df: number) {
	const x = df / (df + t * t);
	return betaIncomplete(x, df / 2, 0.5);
}

/**
 * Welch's t-test for two independent samples (unequal variance).
 */
function welchTTest(a: number[], b: number[]) {
	if (a.length < 2 || b.length < 2) { return null; }
	const meanA = a.reduce((s, v) => s + v, 0) / a.length;
	const meanB = b.reduce((s, v) => s + v, 0) / b.length;
	const varA = a.reduce((s, v) => s + (v - meanA) ** 2, 0) / (a.length - 1);
	const varB = b.reduce((s, v) => s + (v - meanB) ** 2, 0) / (b.length - 1);
	const seA = varA / a.length;
	const seB = varB / b.length;
	const seDiff = Math.sqrt(seA + seB);
	if (seDiff === 0) { return null; }
	const t = (meanB - meanA) / seDiff;
	// Welch-Satterthwaite degrees of freedom
	const df = (seA + seB) ** 2 / ((seA ** 2) / (a.length - 1) + (seB ** 2) / (b.length - 1));
	const pValue = tDistPValue(t, df);
	const significant = pValue < 0.05;
	let confidence;
	if (pValue < 0.01) { confidence = 'high'; }
	else if (pValue < 0.05) { confidence = 'medium'; }
	else if (pValue < 0.1) { confidence = 'low'; }
	else { confidence = 'none'; }
	return { t: Math.round(t * 100) / 100, df: Math.round(df * 10) / 10, pValue: Math.round(pValue * 1000) / 1000, significant, confidence };
}

/**
 * Compute robust stats for a metric array.
 */
function robustStats(raw: number[]) {
	const valid = raw.filter(v => v >= 0);
	if (valid.length === 0) { return null; }
	const cleaned = removeOutliers(valid);
	if (cleaned.length === 0) { return null; }
	const sorted = [...cleaned].sort((a, b) => a - b);
	const med = median(sorted);
	const p95 = sorted[Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1)];
	const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
	const variance = sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / sorted.length;
	const stddev = Math.sqrt(variance);
	const cv = mean > 0 ? stddev / mean : 0;
	return {
		median: Math.round(med * 100) / 100,
		p95: Math.round(p95 * 100) / 100,
		min: sorted[0],
		max: sorted[sorted.length - 1],
		mean: Math.round(mean * 100) / 100,
		stddev: Math.round(stddev * 100) / 100,
		cv: Math.round(cv * 1000) / 1000,
		n: sorted.length,
		nOutliers: valid.length - cleaned.length,
	};
}

/**
 * Simple linear regression slope (y per unit x).
 */
function linearRegressionSlope(values: number[]) {
	const n = values.length;
	if (n < 2) { return 0; }
	let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
	for (let i = 0; i < n; i++) {
		sumX += i;
		sumY += values[i];
		sumXY += i * values[i];
		sumX2 += i * i;
	}
	return (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
}

/**
 * Format a single metric line for console output.
 */
function summarize(values: number[], label: string, unit: string) {
	const s = robustStats(values);
	if (!s) { return `  ${label}: (no data)`; }
	const cv = s.cv > 0.15 ? ` cv=${(s.cv * 100).toFixed(0)}%⚠` : ` cv=${(s.cv * 100).toFixed(0)}%`;
	const outliers = s.nOutliers > 0 ? ` (${s.nOutliers} outlier${s.nOutliers > 1 ? 's' : ''} removed)` : '';
	return `  ${label}: median=${s.median}${unit}, p95=${s.p95}${unit},${cv}${outliers} [n=${s.n}]`;
}

/**
 * Compute duration between two chat perf marks.
 */
function markDuration(marks: Array<{ name: string; startTime: number }>, from: string, to: string) {
	const fromMark = marks.find(m => m.name.endsWith('/' + from));
	const toMark = marks.find(m => m.name.endsWith('/' + to));
	if (fromMark && toMark) {
		return toMark.startTime - fromMark.startTime;
	}
	return -1;
}

const METRIC_DEFS: [string, string, string][] = [
	['timeToFirstToken', 'timing', 'ms'],
	['timeToComplete', 'timing', 'ms'],
	['timeToRenderComplete', 'timing', 'ms'],
	['timeToUIUpdated', 'timing', 'ms'],
	['instructionCollectionTime', 'timing', 'ms'],
	['agentInvokeTime', 'timing', 'ms'],
	['heapDelta', 'memory', 'MB'],
	['heapDeltaPostGC', 'memory', 'MB'],
	['gcDurationMs', 'memory', 'ms'],
	['layoutCount', 'rendering', ''],
	['layoutDurationMs', 'rendering', 'ms'],
	['recalcStyleCount', 'rendering', ''],
	['forcedReflowCount', 'rendering', ''],
	['longTaskCount', 'rendering', ''],
	['longAnimationFrameCount', 'rendering', ''],
	['longAnimationFrameTotalMs', 'rendering', 'ms'],
	['frameCount', 'rendering', ''],
	['compositeLayers', 'rendering', ''],
	['paintCount', 'rendering', ''],
	['extHostHeapUsedBefore', 'extHost', 'MB'],
	['extHostHeapUsedAfter', 'extHost', 'MB'],
	['extHostHeapDelta', 'extHost', 'MB'],
	['extHostHeapDeltaPostGC', 'extHost', 'MB'],
];

export {
	ROOT,
	DATA_DIR,
	METRIC_DEFS,
	loadConfig,
	getElectronPath,
	getRepoRoot,
	isVersionString,
	resolveBuild,
	preseedStorage,
	buildEnv,
	buildArgs,
	writeSettings,
	prepareRunDir,
	median,
	removeOutliers,
	robustStats,
	welchTTest,
	linearRegressionSlope,
	summarize,
	markDuration,
	launchVSCode,
	getNextExtHostInspectPort,
	connectToExtHostInspector,
};
