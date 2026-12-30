/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function readArguments(): { args: string[]; fromPowerShell: boolean } {
    // PowerShell passes arguments as JSON to preserve native argument quoting.
    const json = process.env.CODE_OSS_DEV_SCRIPT_ARGS;
    delete process.env.CODE_OSS_DEV_SCRIPT_ARGS;
    if (!json) {
        return { args: process.argv.slice(2), fromPowerShell: false };
    }
    const args: unknown = JSON.parse(json);
    if (!isStringArray(args)) {
        throw new TypeError('Expected a JSON array of command-line arguments');
    }
    return { args, fromPowerShell: true };
}
