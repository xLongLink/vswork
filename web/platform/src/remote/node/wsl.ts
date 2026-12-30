/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as fs from 'fs';

import { join } from '@vswork/core/common/path.js';
import { getWindowsBuildNumberAsync } from '@vswork/core/node/windowsVersion.js';

let hasWSLFeaturePromise: Promise<boolean> | undefined;

export async function hasWSLFeatureInstalled(refresh = false): Promise<boolean> {
    if (hasWSLFeaturePromise === undefined || refresh) {
        hasWSLFeaturePromise = testWSLFeatureInstalled();
    }
    return hasWSLFeaturePromise;
}

async function testWSLFeatureInstalled(): Promise<boolean> {
    const windowsBuildNumber = await getWindowsBuildNumberAsync();
    if (windowsBuildNumber === 0) {
        return false;
    }
    if (windowsBuildNumber >= 22000) {
        const wslExePath = getWSLExecutablePath();
        if (wslExePath) {
            return new Promise<boolean>((s) => {
                try {
                    cp.execFile(wslExePath, ['--status'], (err) => s(!err));
                } catch {
                    s(false);
                }
            });
        }
    } else {
        const dllPath = getLxssManagerDllPath();
        if (dllPath) {
            try {
                if ((await fs.promises.stat(dllPath)).isFile()) {
                    return true;
                }
            } catch {
                return false;
            }
        }
    }
    return false;
}

function getSystem32Path(subPath: string): string | undefined {
    const systemRoot = process.env['SystemRoot'];
    if (systemRoot) {
        const is32ProcessOn64Windows = Object.hasOwn(process.env, 'PROCESSOR_ARCHITEW6432');
        return join(systemRoot, is32ProcessOn64Windows ? 'Sysnative' : 'System32', subPath);
    }
    return undefined;
}

function getWSLExecutablePath(): string | undefined {
    return getSystem32Path('wsl.exe');
}

/**
 * In builds < 22000 this dll indicates that WSL is installed
 */
function getLxssManagerDllPath(): string | undefined {
    return getSystem32Path('lxss\\LxssManager.dll');
}
