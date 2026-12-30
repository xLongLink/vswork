/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import { suite, test } from 'node:test';
import * as os from 'os';
import * as path from 'path';

import { readBunLockfile } from '../../../web/core/build/bunLock.ts';
import {
    ensureOSProxyResolverPlatformPackage,
    getOSProxyResolverExcludeFilter,
    getOSProxyResolverPlatformFiles,
    osProxyResolverPlatforms
} from '../../../web/desktop/build/osProxyResolver.ts';
import { writeBunLockfile } from './bunLockfileFixture.ts';

suite('osProxyResolver', () => {
    test('selects the target platform package', () => {
        assert.deepStrictEqual(getOSProxyResolverPlatformFiles('linux', 'x64'), [
            'node_modules/@vscode/os-proxy-resolver-linux-x64-gnu/**'
        ]);
        assert.deepStrictEqual(getOSProxyResolverPlatformFiles('linux', 'armhf'), [
            'node_modules/@vscode/os-proxy-resolver-linux-arm-gnueabihf/**'
        ]);
        assert.deepStrictEqual(getOSProxyResolverPlatformFiles('linux', 'arm64'), [
            'node_modules/@vscode/os-proxy-resolver-linux-arm64-gnu/**'
        ]);
        assert.deepStrictEqual(getOSProxyResolverPlatformFiles('alpine', 'arm64'), []);
    });

    test('excludes non-target platform packages', () => {
        assert.deepStrictEqual(getOSProxyResolverExcludeFilter('linux', 'x64'), [
            '**',
            ...osProxyResolverPlatforms
                .filter((platform) => platform !== 'linux-x64-gnu')
                .map((platform) => `!**/node_modules/@vscode/os-proxy-resolver-${platform}/**`)
        ]);
        assert.deepStrictEqual(getOSProxyResolverExcludeFilter('alpine', 'arm64'), [
            '**',
            ...osProxyResolverPlatforms.map((platform) => `!**/node_modules/@vscode/os-proxy-resolver-${platform}/**`)
        ]);
    });

    test('excludes the musl packages from the glibc linux targets', () => {
        assert.deepStrictEqual(getOSProxyResolverExcludeFilter('linux', 'x64'), [
            '**',
            '!**/node_modules/@vscode/os-proxy-resolver-darwin-arm64/**',
            '!**/node_modules/@vscode/os-proxy-resolver-darwin-x64/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-arm-gnueabihf/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-arm64-gnu/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-arm64-musl/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-x64-musl/**',
            '!**/node_modules/@vscode/os-proxy-resolver-win32-arm64-msvc/**',
            '!**/node_modules/@vscode/os-proxy-resolver-win32-x64-msvc/**'
        ]);
        assert.deepStrictEqual(getOSProxyResolverExcludeFilter('linux', 'arm64'), [
            '**',
            '!**/node_modules/@vscode/os-proxy-resolver-darwin-arm64/**',
            '!**/node_modules/@vscode/os-proxy-resolver-darwin-x64/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-arm-gnueabihf/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-arm64-musl/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-x64-gnu/**',
            '!**/node_modules/@vscode/os-proxy-resolver-linux-x64-musl/**',
            '!**/node_modules/@vscode/os-proxy-resolver-win32-arm64-msvc/**',
            '!**/node_modules/@vscode/os-proxy-resolver-win32-x64-msvc/**'
        ]);
    });

    // Fails when a version bump adds a platform package, which is how the musl binaries first leaked into the RPM.
    test('accounts for every platform package in the lockfile', () => {
        const lockFile = readBunLockfile(path.join(import.meta.dirname, '..', '..', '..', 'bun.lock'));
        const lockedPlatforms = Object.values(lockFile.packages)
            .map(([id]) => /^@vscode\/os-proxy-resolver-(?<platform>.+)@/.exec(id)?.groups?.platform)
            .filter((platform) => platform !== undefined)
            .sort();

        assert.deepStrictEqual(lockedPlatforms, [...osProxyResolverPlatforms].sort());
    });

    test('materializes a missing target platform package', async () => {
        const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-os-proxy-resolver-platform-test-'));
        const nodeModulesRoot = path.join(repoRoot, 'node_modules');
        try {
            fs.mkdirSync(nodeModulesRoot, { recursive: true });
            const name = '@vscode/os-proxy-resolver-linux-x64-gnu';
            const version = '0.2.0';
            const archive = await new Bun.Archive(
                {
                    'package/package.json': JSON.stringify({ name, version }),
                    'package/os_proxy_resolver.node': 'native'
                },
                { compress: 'gzip' }
            ).bytes();
            const integrity = `sha512-${Bun.CryptoHasher.hash('sha512', archive, 'base64')}`;
            writeBunLockfile(path.join(repoRoot, 'bun.lock'), { [name]: { version, integrity } });
            await ensureOSProxyResolverPlatformPackage('linux', 'x64', nodeModulesRoot, {
                fetch: () => Promise.resolve(new Response(archive))
            });

            assert(
                fs.existsSync(
                    path.join(nodeModulesRoot, '@vscode', 'os-proxy-resolver-linux-x64-gnu', 'os_proxy_resolver.node')
                )
            );
        } finally {
            fs.rmSync(repoRoot, { recursive: true, force: true });
        }
    });
});
