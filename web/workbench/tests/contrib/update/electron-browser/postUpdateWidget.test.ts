/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, timeout } from '@vswork/core/common/async.js';
import { bufferToStream, VSBuffer } from '@vswork/core/common/buffer.js';
import { IRequestContext } from '@vswork/core/parts/request/common/request.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { ILayoutService } from '@vswork/platform/layout/browser/layoutService.js';
import { IMarkdownRendererService } from '@vswork/platform/markdown/browser/markdownRenderer.js';
import { IMeteredConnectionService } from '@vswork/platform/meteredConnection/common/meteredConnection.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService } from '@vswork/platform/request/common/request.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { PostUpdateWidgetContribution } from '../../../../src/contrib/update/browser/postUpdateWidget.js';
import { IHostService } from '../../../../src/services/host/browser/host.js';

class TestRequestService extends mock<IRequestService>() {
    requestCount = 0;

    override request(): Promise<IRequestContext> {
        return asPromise(() => {
            this.requestCount++;
            return { res: { statusCode: 200, headers: {} }, stream: bufferToStream(VSBuffer.fromString('')) };
        });
    }
}

suite('PostUpdateWidgetContribution (Electron)', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createContribution(isConnectionMetered: boolean): TestRequestService {
        const requestService = new TestRequestService();
        const configurationService = new TestConfigurationService();
        store.add(configurationService.onDidChangeConfigurationEmitter);
        store.add(
            new PostUpdateWidgetContribution(
                new (class extends mock<ICommandService>() {})(),
                configurationService,
                new (class extends mock<IHostService>() {
                    override hadLastFocus(): Promise<boolean> {
                        return Promise.resolve(true);
                    }
                })(),
                new (class extends mock<IHoverService>() {})(),
                new (class extends mock<ILayoutService>() {})(),
                new (class extends mock<IMarkdownRendererService>() {})(),
                new (class extends mock<IMeteredConnectionService>() {
                    override readonly isConnectionMetered = isConnectionMetered;
                })(),
                new (class extends mock<IOpenerService>() {})(),
                new (class extends mock<IProductService>() {
                    override readonly version = '1.135.0';
                    override readonly commit = 'current';
                })(),
                requestService,
                new (class extends mock<IStorageService>() {
                    override getObject<T>(): T | undefined {
                        return { version: '1.134.0', commit: 'previous', timestamp: 0 } as T;
                    }
                    override store(): void {}
                })(),
                new (class extends mock<ITelemetryService>() {})()
            )
        );
        return requestService;
    }

    test('requests update info automatically after a version change when unmetered', async () => {
        const requestService = createContribution(false);

        await timeout(0);

        assert.strictEqual(requestService.requestCount, 1);
    });

    test('skips the automatic request while metered but preserves the explicit command', async () => {
        const requestService = createContribution(true);

        await timeout(0);
        assert.strictEqual(requestService.requestCount, 0);

        const command = CommandsRegistry.getCommand('_update.showUpdateInfo');
        assert.ok(command);
        await command.handler(undefined as never);
        assert.strictEqual(requestService.requestCount, 1);
    });
});
