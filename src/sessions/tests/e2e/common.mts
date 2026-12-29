/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Shared helpers for the Sessions E2E test infrastructure.
 */

import fs from 'node:fs';
import path from 'node:path';

const APP_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..', '..');
const SCENARIOS_DIR = path.join(import.meta.dirname, 'scenarios');

// ---------------------------------------------------------------------------
// Scenario parser
// ---------------------------------------------------------------------------

function parseScenario(filePath: string) {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const lines = raw.split('\n');
    let name = path.basename(filePath, '.scenario.md');
    const steps = [];
    let inSteps = false;

    for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('# ')) {
            name = trimmed.slice(2).trim();
        }
        if (/^## steps?$/i.test(trimmed)) {
            inSteps = true;
            continue;
        }
        if (trimmed.startsWith('## ')) {
            inSteps = false;
            continue;
        }
        if (inSteps) {
            const m = trimmed.match(/^(?:-|\d+\.)\s+(.*)/);
            if (m) {
                steps.push(m[1].trim());
            }
        }
    }
    return { name, steps, filePath };
}

function discoverScenarios() {
    return fs
        .readdirSync(SCENARIOS_DIR)
        .filter((f) => f.endsWith('.scenario.md'))
        .sort()
        .map((f) => parseScenario(path.join(SCENARIOS_DIR, f)));
}

// ---------------------------------------------------------------------------
// playwright-cli wrapper
// ---------------------------------------------------------------------------

export function normalizeLabel(text: string) {
    return text
        .replace(/[\uE000-\uF8FF]/g, '')
        .trim()
        .toLowerCase();
}

export function resolveSemanticCommand(cmd: string, snapshot: string) {
    const match = cmd.match(/^(click|focus)\s+(\w+)\s+"([^"]+)"$/);
    if (!match) {
        return cmd;
    }
    const [, action, role, label] = match;
    const needle = normalizeLabel(label);
    for (const line of snapshot.split('\n')) {
        const item = line.match(/- '?(\w+) "([^"]+)".*?\[ref=((?:f\d+)?e\d+)\]/);
        if (!item || item[1] !== role) {
            continue;
        }
        const name = normalizeLabel(item[2]);
        if (name && (name.includes(needle) || needle.includes(name))) {
            const command = role === 'textbox' && needle === 'chat input' ? 'focus' : action;
            return `${command} ${item[3]}`;
        }
    }
    return undefined;
}

function runPlaywrightCli(args: string | string[]) {
    const argList = Array.isArray(args) ? args : (args.match(/"[^"]*"|\S+/g) || []).map((s) => s.replace(/^"|"$/g, ''));
    const command = argList[0] === 'focus' ? ['eval', 'element => element.focus()', argList[1]] : argList;
    const result = Bun.spawnSync([process.execPath, 'run', '--silent', '--bun', 'playwright-cli', ...command], {
        cwd: APP_ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000
    });
    return { ok: result.success, stdout: result.stdout.toString(), stderr: result.stderr.toString() };
}

function getSnapshot() {
    const result = runPlaywrightCli(['snapshot']);
    if (!result.ok) {
        console.error(`  [snapshot] failed: ${result.stderr}`);
        return { stdout: '', path: '' };
    }
    const fileMatch = result.stdout.match(/\[Snapshot\]\((.+?\.yml)\)/);
    let pathStr = '';
    if (fileMatch) {
        pathStr = path.join(APP_ROOT, fileMatch[1]);
        try {
            const content = fs.readFileSync(pathStr, 'utf-8');
            if (!content.trim()) {
                console.error(`  [snapshot] file is empty`);
            }
            return { stdout: content, path: pathStr };
        } catch (e) {
            console.error(`  [snapshot] failed to read: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return { stdout: result.stdout, path: pathStr };
}

// ---------------------------------------------------------------------------
// Server management
// ---------------------------------------------------------------------------

const port = 9100 + Math.floor(Math.random() * 900);
const url = `http://localhost:${port}/`;

async function startServer() {
    const server = Bun.spawn(
        [process.execPath, 'src/sessions/build/dev.mts', '--no-open', '--mock', '--port', String(port)],
        { cwd: APP_ROOT, stdio: ['ignore', 'ignore', 'inherit'] }
    );
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline && server.exitCode === null) {
        const response = await fetch(url, { signal: AbortSignal.timeout(1000) }).catch(() => undefined);
        await response?.body?.cancel();
        if (response?.status === 200) {
            return server;
        }
        await Bun.sleep(500);
    }
    server.kill();
    throw new Error(`Server at ${url} failed to start`);
}

export async function* withBrowser<T>(scenarios: T[]) {
    const server = await startServer();
    try {
        for (const scenario of scenarios) {
            try {
                const opened = runPlaywrightCli(['open', `${url}?skip-sessions-welcome`, '--headed']);
                if (!opened.ok) {
                    throw new Error(`Failed to open browser: ${opened.stderr || opened.stdout}`);
                }
                await Bun.sleep(3000);
                yield scenario;
            } finally {
                runPlaywrightCli('close');
            }
        }
    } finally {
        server.kill();
        await server.exited;
    }
}

// ---------------------------------------------------------------------------
// Commands file paths
// ---------------------------------------------------------------------------

function commandsPathForScenario(scenarioPath: string) {
    const dir = path.join(path.dirname(scenarioPath), 'generated');
    const name = path.basename(scenarioPath, '.scenario.md') + '.commands.json';
    return path.join(dir, name);
}

export {
    APP_ROOT,
    SCENARIOS_DIR,
    parseScenario,
    discoverScenarios,
    runPlaywrightCli,
    getSnapshot,
    commandsPathForScenario
};
