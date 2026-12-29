/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { TestConfiguration } from '@vscode/test-cli';
import { $ } from 'bun';

const root = resolve(import.meta.dirname, '../..');
const reports = process.env.BUILD_ARTIFACTSTAGINGDIRECTORY || process.env.GITHUB_WORKSPACE;
export const baseArgs = [
    '--disable-telemetry',
    '--disable-experiments',
    '--skip-welcome',
    '--skip-release-notes',
    `--crash-reporter-directory=${root}/.build/crashes`,
    '--no-cached-data',
    '--disable-updates',
    '--use-inmemory-secretstorage',
    '--disable-workspace-trust'
];
const fromPath =
    process.env.INTEGRATION_TEST_ELECTRON_PATH ||
    join(root, 'src/desktop/build', process.platform === 'win32' ? 'code.bat' : 'code.sh');

function mocha(label: string) {
    const timeout = label === 'vscode-colorize-perf-tests' ? 6_000_000 : 60_000;
    if (!reports) return { timeout };
    const prefix = process.env.VSCODE_BROWSER
        ? `${process.env.VSCODE_BROWSER} Browser `
        : process.env.REMOTE_VSCODE
          ? 'Remote '
          : '';
    const suite = `${prefix}Integration ${label} tests`;
    return {
        timeout,
        reporter: 'mocha-multi-reporters',
        reporterOptions: {
            reporterEnabled: 'spec, mocha-junit-reporter',
            mochaJunitReporterReporterOptions: {
                testsuitesTitle: `${suite} ${process.platform}`,
                mochaFile: join(
                    reports,
                    `test-results/${process.platform}-${process.arch}-${suite.toLowerCase().replace(/[^\w]/g, '-')}-results.xml`
                )
            }
        }
    };
}

export async function runExtensions(args: string[], launchArgs: string[], env: NodeJS.ProcessEnv = process.env) {
    const temporary = mkdtempSync(join(tmpdir(), 'extension-tests-'));
    function suite(label: string, workspace?: string, tests = '**', extension = label): TestConfiguration {
        const extensionDevelopmentPath = join(root, 'src/extensions', extension);
        return {
            label,
            platform: 'desktop',
            extensionDevelopmentPath,
            files: `../../src/extensions/${extension}/out/${tests}/*.test.js`,
            workspaceFolder:
                workspace === 'temp' ? join(temporary, label) : workspace && join(extensionDevelopmentPath, workspace),
            launchArgs,
            mocha: mocha(label),
            useInstallation: { fromPath },
            env: { VSCODE_SKIP_PRELAUNCH: '1' }
        };
    }

    // The CLI resolves modules and test globs relative to its JSON configuration.
    mkdirSync(join(root, '.build'), { recursive: true });
    const directory = mkdtempSync(join(root, '.build/extension-tests-'));
    try {
        mkdirSync(join(temporary, 'git'));
        const config = join(directory, 'tests.json');
        await Bun.write(
            config,
            JSON.stringify([
                suite('markdown-language-features', 'test-workspace'),
                suite('ipynb', 'temp'),
                suite('notebook-renderers', 'temp'),
                suite('vscode-colorize-tests', 'test'),
                suite('terminal-suggest', 'temp'),
                suite('vscode-colorize-perf-tests', 'test'),
                suite('configuration-editing', 'temp'),
                suite('npm', 'temp'),
                suite('github-authentication', 'temp'),
                suite('microsoft-authentication'),
                suite('vscode-api-tests-folder', 'testWorkspace', 'singlefolder-tests/**', 'vscode-api-tests'),
                suite(
                    'vscode-api-tests-workspace',
                    'testworkspace.code-workspace',
                    'workspace-tests/**',
                    'vscode-api-tests'
                ),
                suite('git', 'temp'),
                suite('git-base')
            ])
        );
        const result = await $`vscode-test --config ${config} ${args}`.env(env).nothrow();
        return result.exitCode;
    } finally {
        rmSync(directory, { recursive: true, force: true });
        rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
    }
}

if (import.meta.main) {
    process.exitCode = await runExtensions(
        process.argv.slice(2),
        process.env.API_TESTS_EXTRA_ARGS?.split(' ') ?? [
            ...baseArgs,
            `--logsPath=${root}/.build/logs/integration-tests`,
            '--disable-extensions'
        ]
    );
}
