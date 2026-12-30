import assert from 'assert';

/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { asPromise } from '@vswork/core/common/async.js';
import { hasKey } from '@vswork/core/common/types.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';

import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { resolveWorkbenchCommonProperties } from '../../../../src/services/telemetry/browser/workbenchCommonProperties.js';

suite('Browser Telemetry - common properties', function () {
    let testStorageService: InMemoryStorageService;

    teardown(() => {
        testStorageService.dispose();
    });

    ensureNoDisposablesAreLeakedInTestSuite();

    setup(() => {
        testStorageService = new InMemoryStorageService();
    });

    test('mixes in additional properties', function () {
        return asPromise(() => {
            const resolveCommonTelemetryProperties = () => {
                return { userId: '1' };
            };

            const props = resolveWorkbenchCommonProperties(
                testStorageService,
                undefined!,
                { isSessionsWindow: false } as IWorkbenchEnvironmentService,
                false,
                resolveCommonTelemetryProperties
            );

            assert.strictEqual(props.userId, '1');
            assert.ok(
                hasKey(props, {
                    commitHash: true,
                    sessionID: true,
                    timestamp: true,
                    'common.platform': true,
                    'common.timesincesessionstart': true,
                    'common.sequence': true,
                    version: true,
                    'common.firstSessionDate': true,
                    'common.lastSessionDate': true,
                    'common.isNewSession': true,
                    'common.machineId': true
                })
            );
        });
    });

    test('mixes in additional dyanmic properties', function () {
        return asPromise(() => {
            let i = 1;
            const resolveCommonTelemetryProperties = () => {
                return Object.defineProperties(
                    {},
                    {
                        userId: {
                            get: () => {
                                return i++;
                            },
                            enumerable: true
                        }
                    }
                );
            };

            const props = resolveWorkbenchCommonProperties(
                testStorageService,
                undefined!,
                { isSessionsWindow: false } as IWorkbenchEnvironmentService,
                false,
                resolveCommonTelemetryProperties
            );
            assert.strictEqual(props.userId, 1);

            const props2 = resolveWorkbenchCommonProperties(
                testStorageService,
                undefined!,
                { isSessionsWindow: false } as IWorkbenchEnvironmentService,
                false,
                resolveCommonTelemetryProperties
            );
            assert.strictEqual(props2.userId, 2);
        });
    });
});
