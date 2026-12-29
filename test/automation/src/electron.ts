/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import { join } from 'path';

import { URI } from 'vscode-uri';

import type { LaunchOptions } from './code';
import { copyExtension } from './extensions';
import { measureAndLog } from './logger';

const root = join(__dirname, '..', '..', '..');

export interface IElectronConfiguration {
    readonly electronPath: string;
    readonly args: string[];
    readonly env?: NodeJS.ProcessEnv;
}

export async function resolveElectronConfiguration(options: LaunchOptions): Promise<IElectronConfiguration> {
    const {
        codePath,
        workspacePath,
        extensionsPath,
        userDataDir,
        remote,
        remoteAuthority,
        logger,
        logsPath,
        crashesPath,
        extraArgs,
        extraEnv
    } = options;
    const env = { ...process.env };

    const args: string[] = [
        '--skip-release-notes',
        '--skip-welcome',
        '--disable-telemetry',
        '--disable-experiments',
        '--no-cached-data',
        '--disable-updates',
        '--disable-extension=vscode.vscode-api-tests',
        `--crash-reporter-directory=${crashesPath}`,
        '--disable-workspace-trust',
        `--logsPath=${logsPath}`
    ];

    // Only add workspace path if provided
    if (workspacePath) {
        args.unshift(workspacePath);
    }

    if (options.useInMemorySecretStorage) {
        args.push('--use-inmemory-secretstorage');
    }
    if (userDataDir) {
        args.push(`--user-data-dir=${userDataDir}`);
    }
    if (extensionsPath) {
        args.push(`--extensions-dir=${extensionsPath}`);
    }
    if (options.verbose) {
        args.push('--verbose');
    }
    if (options.extensionDevelopmentPath) {
        args.push(`--extensionDevelopmentPath=${options.extensionDevelopmentPath}`);
    }

    if (remote) {
        if (!workspacePath) {
            throw new Error('Workspace path is required when running remote');
        }
        // Replace workspace path with URI
        const workspaceUri = remoteAuthority
            ? URI.from({
                  scheme: 'vscode-remote',
                  authority: remoteAuthority,
                  path: URI.file(workspacePath).path
              }).toString()
            : `vscode-remote://test+test/${URI.file(workspacePath).path}`;
        args[0] = `--${workspacePath.endsWith('.code-workspace') ? 'file' : 'folder'}-uri=${workspaceUri}`;

        if (codePath) {
            if (!extensionsPath) {
                throw new Error('Extensions path is required when running against a build at the moment.');
            }
            // running against a build: copy the test resolver extension
            await measureAndLog(
                () => copyExtension(root, extensionsPath, 'vscode-test-resolver'),
                'copyExtension(vscode-test-resolver)',
                logger
            );
        }
        args.push('--enable-proposed-api=vscode.vscode-test-resolver');
        if (userDataDir) {
            const remoteDataDir = `${userDataDir}-server`;
            fs.mkdirSync(remoteDataDir, { recursive: true });
            env.TESTRESOLVER_DATA_FOLDER = remoteDataDir;
        }
        env.TESTRESOLVER_LOGS_FOLDER = join(logsPath, 'server');
        // Exercise the remote server's exit diagnostics (see `installServerProcessExitDiagnostics`
        // in server-main.ts) so unexpected server exits are explained in the captured logs,
        // even when running smoke tests locally (where `isCI` is false).
        env.VSCODE_SERVER_EXIT_DIAGNOSTICS = '1';
        if (options.verbose) {
            env.TESTRESOLVER_LOG_LEVEL = 'trace';
        }
    }

    if (!codePath) {
        args.unshift(options.sourceAppRoot ?? root);
    }

    if (extraArgs) {
        args.push(...extraArgs);
    }

    // Apply extraEnv last so caller-provided env truly has final precedence
    // over anything resolveElectronConfiguration sets (e.g. TESTRESOLVER_*).
    // Copilot review feedback #317545.
    if (extraEnv) {
        for (const [key, value] of Object.entries(extraEnv)) {
            if (value === undefined) {
                delete env[key];
            } else {
                env[key] = value;
            }
        }
    }

    const electronPath = codePath ? getBuildElectronPath(codePath) : getDevElectronPath();

    return { env, args, electronPath };
}

function findFilePath(root: string, path: string): string {
    // First check if the path exists directly in the root
    const directPath = join(root, path);
    if (fs.existsSync(directPath)) {
        return directPath;
    }

    // If not found directly, search through subdirectories
    const entries = fs.readdirSync(root, { withFileTypes: true });

    for (const entry of entries) {
        if (entry.isDirectory()) {
            const found = join(root, entry.name, path);
            if (fs.existsSync(found)) {
                return found;
            }
        }
    }

    throw new Error(`Could not find ${path} in any subdirectory`);
}

function parseVersion(version: string) {
    const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
    if (!match) {
        throw new Error(`Invalid version string: ${version}`);
    }
    const [, major, minor, patch] = match;
    return { major: parseInt(major), minor: parseInt(minor), patch: parseInt(patch) };
}

export function readManifestString(path: string, key: string): string {
    const manifest: unknown = JSON.parse(fs.readFileSync(path, 'utf8'));
    const value: unknown = manifest && typeof manifest === 'object' && Reflect.get(manifest, key);
    if (typeof value !== 'string' || !value) {
        throw new Error(`Expected ${key} in ${path}`);
    }
    return value;
}

export function getDevElectronPath(): string {
    const buildPath = join(root, '.build');
    const product = join(root, 'product.json');

    switch (process.platform) {
        case 'darwin':
            return join(
                buildPath,
                'electron',
                `${readManifestString(product, 'nameLong')}.app`,
                'Contents',
                'MacOS',
                readManifestString(product, 'nameShort')
            );
        case 'linux':
            return join(buildPath, 'electron', readManifestString(product, 'applicationName'));
        case 'win32':
            return join(buildPath, 'electron', `${readManifestString(product, 'nameShort')}.exe`);
        default:
            throw new Error('Unsupported platform.');
    }
}

export function getBuildElectronPath(root: string): string {
    switch (process.platform) {
        case 'darwin': {
            const { major, minor } = parseVersion(getBuildVersion(root));
            // For macOS builds using the legacy Electron binary name, versions up to and including
            // 1.109.x ship the executable as "Electron". From later versions onward, the executable
            // is renamed to match product.nameShort. This check preserves compatibility with older
            // builds; update the cutoff here only if the binary naming scheme changes again.
            if (major === 1 && minor <= 109) {
                return join(root, 'Contents', 'MacOS', 'Electron');
            } else {
                return join(root, 'Contents', 'MacOS', readManifestString(getBuildProductPath(root), 'nameShort'));
            }
        }
        case 'linux': {
            return join(root, readManifestString(getBuildProductPath(root), 'applicationName'));
        }
        case 'win32': {
            return join(root, `${readManifestString(getBuildProductPath(root), 'nameShort')}.exe`);
        }
        default:
            throw new Error('Unsupported platform.');
    }
}

function getBuildManifestPath(root: string, file: string): string {
    switch (process.platform) {
        case 'darwin':
            return join(root, 'Contents', 'Resources', 'app', file);
        case 'win32':
            // On Windows the built app may nest the payload inside a subdirectory
            // (e.g. VSCode-win32-x64), so search for the manifest rather than
            // assuming it lives directly under the root.
            return findFilePath(root, join('resources', 'app', file));
        default:
            return join(root, 'resources', 'app', file);
    }
}

export function getBuildProductPath(root: string): string {
    return getBuildManifestPath(root, 'product.json');
}

export function getBuildVersion(root: string): string {
    return readManifestString(getBuildManifestPath(root, 'package.json'), 'version');
}
