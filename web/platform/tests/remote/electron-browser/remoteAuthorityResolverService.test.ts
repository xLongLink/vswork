/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import product from '../../../src/product/common/product.js';
import { IProductService } from '../../../src/product/common/productService.js';
import {
    RemoteAuthorityResolverError,
    RemoteAuthorityResolverErrorCode,
    WebSocketRemoteConnection
} from '../../../src/remote/common/remoteAuthorityResolver.js';
import { ElectronRemoteResourceLoader } from '../../../src/remote/electron-browser/electronRemoteResourceLoader.js';
import { RemoteAuthorityResolverService } from '../../../src/remote/electron-browser/remoteAuthorityResolverService.js';

suite('RemoteAuthorityResolverService', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('issue #147318: RemoteAuthorityResolverError keeps the same type', async () => {
        const productService: IProductService = { _serviceBrand: undefined, ...product };
        const service = new RemoteAuthorityResolverService(
            productService,
            new (mock<ElectronRemoteResourceLoader>())()
        );
        const result = service.resolveAuthority('test+x');
        service._setResolvedAuthorityError(
            'test+x',
            new RemoteAuthorityResolverError('something', RemoteAuthorityResolverErrorCode.TemporarilyNotAvailable)
        );
        try {
            await result;
            assert.fail();
        } catch (err) {
            assert.strictEqual(RemoteAuthorityResolverError.isTemporarilyNotAvailable(err), true);
        }
        service.dispose();
    });

    test('getConnectionData falls back to the resolved authority token', async () => {
        const productService: IProductService = { _serviceBrand: undefined, ...product };
        const service = new RemoteAuthorityResolverService(
            productService,
            new (mock<ElectronRemoteResourceLoader>())()
        );
        const result = service.resolveAuthority('test+x');
        service._setResolvedAuthority({
            authority: 'test+x',
            connectTo: new WebSocketRemoteConnection('localhost', 1234),
            connectionToken: 'abc'
        });
        await result;
        assert.strictEqual(service.getConnectionData('test+x')?.connectionToken, 'abc');
        service._setAuthorityConnectionToken('test+x', 'env');
        assert.strictEqual(service.getConnectionData('test+x')?.connectionToken, 'env');
        service.dispose();
    });
});
