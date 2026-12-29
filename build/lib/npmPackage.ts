/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'node:fs';
import path from 'node:path';

import { readBunLockfile, workspacePackages } from './bunLock.ts';

export interface EnsureNpmPackageOptions {
    fetch?: (url: string) => Promise<Response>;
    retryDelay?: number;
}

export async function ensureNpmPackage(
    packageName: string,
    nodeModulesRoot = 'node_modules',
    options: EnsureNpmPackageOptions = {}
): Promise<void> {
    const packageDir = path.join(nodeModulesRoot, packageName);
    if (fs.existsSync(packageDir)) {
        return;
    }

    const lockFilePath = path.join(path.dirname(nodeModulesRoot), 'bun.lock');
    const matches = workspacePackages(readBunLockfile(lockFilePath), '').filter((entry) => entry.name === packageName);
    if (matches.length !== 1) {
        throw new Error(
            `Expected one version of ${packageName} in ${lockFilePath}, found ${matches.length}. Run bun install to refresh the lockfile.`
        );
    }
    const { version, integrity } = matches[0];
    const storeDir = path.join(nodeModulesRoot, '.bun', 'node_modules', packageName);
    const manifest = Bun.file(path.join(storeDir, 'package.json'));
    if ((await manifest.exists()) && ((await manifest.json()) as { version?: unknown }).version === version) {
        fs.mkdirSync(path.dirname(packageDir), { recursive: true });
        fs.symlinkSync(fs.realpathSync(storeDir), packageDir, 'junction');
        return;
    }
    await materializeNpmPackageVersion(packageName, version, packageDir, integrity, options);
}

async function download(
    url: string,
    { fetch = globalThis.fetch, retryDelay = 1000 }: EnsureNpmPackageOptions
): Promise<Uint8Array> {
    const attempts = 3;
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url);
            if (!response.ok) {
                await response.body?.cancel();
                throw Object.assign(new Error(`HTTP ${response.status}`), { code: `E${response.status}` });
            }
            return await response.bytes();
        } catch (cause) {
            const code = (cause as NodeJS.ErrnoException | null)?.code ?? '';
            const message = `${url} failed (attempt ${attempt}/${attempts}): ${cause}`;
            if (
                attempt === attempts ||
                !/^(ECONNRESET|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT|ESOCKETTIMEDOUT|E408|E429|E5\d\d)$/.test(code)
            ) {
                throw new Error(message, { cause });
            }
            console.warn(`${message}. Retrying in ${retryDelay}ms...`);
            await Bun.sleep(retryDelay);
        }
    }
}

export async function materializeNpmPackageVersion(
    packageName: string,
    version: string,
    targetDir: string,
    integrity: string | undefined,
    options: EnsureNpmPackageOptions = {}
): Promise<void> {
    const expected = integrity?.split(/\s+/).find((value) => value.startsWith('sha512-'));
    if (!expected) {
        throw new Error(`Missing SHA-512 integrity for ${packageName}@${version}`);
    }
    const url = `https://registry.npmjs.org/${packageName}/-/${path.posix.basename(packageName)}-${version}.tgz`;
    const bytes = await download(url, options);
    if (`sha512-${Bun.CryptoHasher.hash('sha512', bytes, 'base64')}` !== expected) {
        throw new Error(`integrity mismatch for ${url}`);
    }

    // Extract beside the destination so a failed download or extraction never leaves a partial package.
    const parent = path.dirname(targetDir);
    fs.mkdirSync(parent, { recursive: true });
    const staging = fs.mkdtempSync(path.join(parent, '.package-'));
    try {
        await new Bun.Archive(bytes).extract(staging, { glob: 'package/**' }).catch((cause) => {
            throw new Error(`Failed to extract ${url}: ${cause}`, { cause });
        });
        const source = path.join(staging, 'package');
        const manifest = (await Bun.file(path.join(source, 'package.json')).json()) as {
            name?: unknown;
            version?: unknown;
        };
        if (manifest.name !== packageName || manifest.version !== version) {
            throw new Error(`Expected ${packageName}@${version} in ${url}`);
        }
        fs.rmSync(targetDir, { recursive: true, force: true });
        fs.renameSync(source, targetDir);
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }
}
