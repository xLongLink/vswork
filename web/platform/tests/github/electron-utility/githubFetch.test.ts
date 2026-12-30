/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { INativeEnvironmentService } from '../../../src/environment/common/environment.js';
import { createFetch } from '../../../src/github/electron-utility/githubFetch.js';
import { NullLogService } from '../../../src/log/common/log.js';
import { INativeHostService } from '../../../src/native/common/native.js';
import { TestConfigurationService } from '../../configuration/common/testConfigurationService.js';
import { gitHubJsonResponse, gitHubRestStep, ProgrammableGitHubServer } from '../node/programmableGitHubServer.js';

suite('Shared process GitHub fetch', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('does not resolve proxy or certificates after cancellation during initialization', async () => {
        // On macOS, the proxy resolver preloads certificates when it is created if certificates are loaded from Node,
        // and that shared initialization keeps running after the request is cancelled.
        const configuration = new TestConfigurationService({
            'http.systemCertificates': true,
            'http.systemCertificatesNode': false
        });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const lookups: string[] = [];
        const fetch = createFetch(
            new (class extends mock<INativeHostService>() {
                override resolveProxy(): Promise<string> {
                    return asPromise(() => {
                        lookups.push('proxy');
                        return 'DIRECT';
                    });
                }
                override loadCertificates(): Promise<string[]> {
                    return asPromise(() => {
                        lookups.push('certificates');
                        return [];
                    });
                }
            })(),
            configuration,
            upcastPartial<INativeEnvironmentService>({ args: { _: [], 'force-disable-user-env': true } }),
            new NullLogService()
        );
        const source = store.add(new CancellationTokenSource());
        const lifetime = store.add(new DisposableStore());
        const pending = fetch('http://127.0.0.1:1', undefined, source.token, lifetime);

        source.cancel();

        await assert.rejects(pending, isCancellationError);
        assert.deepStrictEqual(lookups, []);
    });

    test('cancels native requests after lazy initialization', async () => {
        const server = store.add(await ProgrammableGitHubServer.start());
        const configuration = new TestConfigurationService({
            'http.systemCertificates': false,
            'http.noProxy': ['127.0.0.1']
        });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const fetch = createFetch(
            new (class extends mock<INativeHostService>() {
                override resolveProxy(): Promise<string> {
                    return Promise.resolve('DIRECT');
                }
                override loadCertificates(): Promise<string[]> {
                    return Promise.resolve([]);
                }
            })(),
            configuration,
            upcastPartial<INativeEnvironmentService>({ args: { _: [], 'force-disable-user-env': true } }),
            new NullLogService()
        );
        const outcomes: { result: string; notified: boolean }[] = [];
        try {
            for (let attempt = 0; attempt < 2; attempt++) {
                const started = new DeferredPromise<void>();
                const release = new DeferredPromise<void>();
                server.enqueue(
                    gitHubRestStep({
                        path: '/request',
                        waitFor: release.p,
                        assert: () => {
                            void started.complete();
                        },
                        response: gitHubJsonResponse({}, { headers: { 'Access-Control-Allow-Origin': '*' } })
                    })
                );
                const source = store.add(new CancellationTokenSource());
                const lifetime = store.add(new DisposableStore());
                const pending = fetch(`${server.apiBaseUrl}/request`, undefined, source.token, lifetime).then(
                    () => 'response',
                    (error) => {
                        if (!isCancellationError(error)) {
                            throw error;
                        }
                        return 'cancelled';
                    }
                );
                lifetime.add(source.token.onCancellationRequested(() => lifetime.dispose()));
                await started.p;
                let notified = false;
                store.add(
                    source.token.onCancellationRequested(() => {
                        notified = true;
                    })
                );
                source.cancel();
                await release.complete();
                outcomes.push({ result: await pending, notified });
            }
            assert.deepStrictEqual(outcomes, [
                { result: 'cancelled', notified: true },
                { result: 'cancelled', notified: true }
            ]);
            server.assertSatisfied();
        } finally {
            await server.disposeAsync();
        }
    });
});
