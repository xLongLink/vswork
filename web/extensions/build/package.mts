/* SPDX-License-Identifier: MIT */

import { rm } from 'node:fs/promises';

import { buildExtensionMedia } from './extensionMedia.mts';
import { packageLocalExtensions, packageNonNativeExtensions } from './extensions.mts';

async function cleanExtensions() {
    await rm(new URL('../../../.build/extensions', import.meta.url), { recursive: true, force: true, maxRetries: 5 });
}

export async function prepareExtensions() {
    await cleanExtensions();
    await packageNonNativeExtensions();
    await buildExtensionMedia(false, '.build/extensions');
}

export function packageNativeExtensions() {
    return packageLocalExtensions(false, 'native');
}

export async function packageDesktopExtensions() {
    await cleanExtensions();
    await packageLocalExtensions(false);
}

export async function packageWebExtensions() {
    await rm(new URL('../../../.build/web/extensions', import.meta.url), {
        recursive: true,
        force: true,
        maxRetries: 5
    });
    await packageLocalExtensions(true);
    await buildExtensionMedia(false, '.build/web/extensions');
}

if (import.meta.main) {
    await (process.argv.includes('--web') ? packageWebExtensions() : packageDesktopExtensions());
}
