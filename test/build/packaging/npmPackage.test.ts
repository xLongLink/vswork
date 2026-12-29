/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suite, test, type TestContext } from 'node:test';

import {
    ensureNpmPackage,
    type EnsureNpmPackageOptions,
    materializeNpmPackageVersion
} from '../../../src/core/build/npmPackage.ts';
import { writeBunLockfile } from './bunLockfileFixture.ts';

const name = '@github/copilot-darwin-arm64';
const version = '1.0.73';
const archive = await new Bun.Archive(
    { 'package/package.json': JSON.stringify({ name, version }), 'package/bin/tool': 'complete' },
    { compress: 'gzip' }
).bytes();

function integrity(bytes: Uint8Array) {
    return 'sha512-' + createHash('sha512').update(bytes).digest('base64');
}

function fixture(t: TestContext) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-npm-package-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const modules = path.join(root, 'node_modules');
    const target = path.join(modules, name);
    const lock = (hash: string) =>
        writeBunLockfile(path.join(root, 'bun.lock'), { [name]: { version, integrity: hash } });
    lock(integrity(archive));
    return { modules, target, lock };
}

suite('npmPackage', () => {
    test('links the installed version from the Bun store without a download', async (t) => {
        const { modules, target } = fixture(t);
        const installed = path.join(modules, '.bun', 'node_modules', name);
        fs.mkdirSync(installed, { recursive: true });
        await Bun.write(path.join(installed, 'package.json'), JSON.stringify({ name, version }));
        await ensureNpmPackage(name, modules, { fetch: () => assert.fail('Unexpected download') });
        assert.equal(fs.realpathSync(target), fs.realpathSync(installed));
    });

    test('uses the locked version after a transient network failure and rate limit', async (t) => {
        const { modules, target } = fixture(t);
        let attempts = 0;
        await ensureNpmPackage(name, modules, {
            retryDelay: 0,
            fetch(url) {
                assert.equal(url, `https://registry.npmjs.org/${name}/-/copilot-darwin-arm64-${version}.tgz`);
                assert.equal(fs.existsSync(target), false);
                if (++attempts === 1) {
                    return Promise.reject(Object.assign(new Error('reset'), { code: 'ECONNRESET' }));
                }
                return Promise.resolve(attempts === 2 ? new Response(null, { status: 429 }) : new Response(archive));
            }
        });
        assert.equal(attempts, 3);
        assert.equal(await Bun.file(path.join(target, 'bin/tool')).text(), 'complete');
        assert.deepEqual(fs.readdirSync(path.dirname(target)), [path.basename(target)]);
    });

    for (const status of [408, 429, 500, 503, 401, 403, 404]) {
        test(`handles HTTP ${status} without publishing partial files`, async (t) => {
            const { modules, target } = fixture(t);
            let attempts = 0;
            await assert.rejects(
                ensureNpmPackage(name, modules, {
                    retryDelay: 0,
                    fetch() {
                        attempts++;
                        return Promise.resolve(new Response('ECONNRESET', { status }));
                    }
                }),
                new RegExp(`HTTP ${status}`)
            );
            assert.equal(attempts, [408, 429, 500, 503].includes(status) ? 3 : 1);
            assert.equal(fs.existsSync(target), false);
        });
    }

    for (const [code, expected] of [
        ['EAI_AGAIN', 3],
        ['ETIMEDOUT', 3],
        ['ECONNREFUSED', 3],
        ['ENOTFOUND', 1],
        ['EACCES', 1],
        ['ABORT_ERR', 1],
        [undefined, 1]
    ] as const) {
        test(`preserves the final ${code ?? 'unclassified'} failure and ignores misleading message text`, async (t) => {
            const { modules } = fixture(t);
            let attempts = 0;
            let lastError: Error;
            await assert.rejects(
                ensureNpmPackage(name, modules, {
                    retryDelay: 0,
                    fetch() {
                        lastError = Object.assign(new Error(`ECONNRESET ${++attempts}`), { code });
                        return Promise.reject(lastError);
                    }
                }),
                (error) => error instanceof Error && error.cause === lastError
            );
            assert.equal(attempts, expected);
        });
    }

    test('rejects missing SHA-512 before requesting a package', async (t) => {
        const { modules, lock } = fixture(t);
        lock('sha1-unused');
        await assert.rejects(
            ensureNpmPackage(name, modules, { fetch: () => assert.fail('Unexpected download') }),
            /Missing SHA-512/
        );
    });

    test('does not retry integrity failures after network recovery', async (t) => {
        const { modules, target } = fixture(t);
        let attempts = 0;
        await assert.rejects(
            ensureNpmPackage(name, modules, {
                retryDelay: 0,
                fetch() {
                    return Promise.resolve(
                        ++attempts === 1 ? new Response(null, { status: 503 }) : new Response('corrupted')
                    );
                }
            }),
            /integrity mismatch/
        );
        assert.equal(attempts, 2);
        assert.equal(fs.existsSync(target), false);
    });

    test('keeps the old package through extraction and identity failures, then replaces it', async (t) => {
        const { target } = fixture(t);
        const old = path.join(target, 'old');
        await Bun.write(old, 'previous');
        let attempts = 0;
        const install = (bytes: Uint8Array<ArrayBuffer>, requestedVersion = version) => {
            const options: EnsureNpmPackageOptions = {
                fetch() {
                    attempts++;
                    return Promise.resolve(new Response(bytes));
                }
            };
            return materializeNpmPackageVersion(name, requestedVersion, target, integrity(bytes), options);
        };
        await assert.rejects(install(Buffer.from('not a tarball')), /Failed to extract/);
        await assert.rejects(install(archive, '0.0.1'), /Expected .*@0\.0\.1/);
        assert.equal(attempts, 2);
        assert.equal(await Bun.file(old).text(), 'previous');
        assert.deepEqual(fs.readdirSync(path.dirname(target)), [path.basename(target)]);
        await install(archive);
        assert.equal(fs.existsSync(old), false);
        assert.equal(await Bun.file(path.join(target, 'bin/tool')).text(), 'complete');
    });
});
