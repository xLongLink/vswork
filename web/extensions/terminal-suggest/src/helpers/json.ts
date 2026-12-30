/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> {
    return isRecord(value) ? value : {};
}

export function records(value: unknown): Record<string, unknown>[] {
    return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function strings(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item: unknown) => typeof item === 'string') : [];
}

export function text(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}
