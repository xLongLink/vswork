/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';

import { readNativeBuildConfig } from '../../../tools/install/nativeBuildEnv.ts';

const root = path.resolve(import.meta.dirname, '../../..');

export function getElectronVersion(rootDir: string = root): string {
    const config = readNativeBuildConfig(rootDir);
    if (config?.runtime !== 'electron' || !config.target) {
        throw new Error(
            `The nativeBuild field of ${path.join(rootDir, 'package.json')} must have the runtime "electron" and a version.`
        );
    }
    return config.target;
}

export function shouldDownloadElectron(repoRoot = root, environment: NodeJS.ProcessEnv = process.env): boolean {
    if (environment.VSCODE_SKIP_PRELAUNCH === '1') {
        return false;
    }
    if (environment.VSCODE_FORCE_PRELAUNCH) {
        return true;
    }

    const electronVersion = getElectronVersion(repoRoot);
    const executable = electronExecutable(repoRoot);
    try {
        const installedVersion = fs
            .readFileSync(path.join(repoRoot, '.build/electron/version'), 'utf8')
            .trim()
            .replace(/^v/, '');
        if (installedVersion !== electronVersion || !fs.statSync(executable).isFile()) {
            return true;
        }
        fs.accessSync(executable, fs.constants.X_OK);
        return false;
    } catch {
        return true;
    }
}

export function electronExecutable(repoRoot = root) {
    const product = JSON.parse(fs.readFileSync(path.join(repoRoot, 'product.json'), 'utf8')) as {
        applicationName: string;
    };
    return path.join(repoRoot, '.build', 'electron', product.applicationName);
}

/**
 * Check the cached Electron version without launching it or requiring installed dependencies.
 */
export function isExpectedElectronInstalled(rootDir: string = root): boolean {
    const electronVersion = getElectronVersion(rootDir);
    try {
        const installedVersion = fs
            .readFileSync(path.join(rootDir, '.build', 'electron', 'version'), 'utf8')
            .trim()
            .replace(/^v/, '');
        return installedVersion === electronVersion;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return false;
        }
        throw error;
    }
}
