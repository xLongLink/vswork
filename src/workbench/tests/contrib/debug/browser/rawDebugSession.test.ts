/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mock, mockObject } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IExtensionHostDebugService } from '@vswork/platform/debug/common/extensionHostDebug.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import { RawDebugSession } from '../../../../src/contrib/debug/browser/rawDebugSession.js';
import { IDebugger } from '../../../../src/contrib/debug/common/debug.js';
import { MockDebugAdapter } from '../common/mockDebug.js';

suite('RawDebugSession', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    function createTestObjects() {
        const debugAdapter = new MockDebugAdapter();
        const dbgr = mockObject<IDebugger>()({ type: 'mock-debug' });

        const session = new RawDebugSession(
            debugAdapter,
            dbgr,
            'sessionId',
            'name',
            new (mock<IExtensionHostDebugService>())(),
            new (mock<IOpenerService>())(),
            new (mock<INotificationService>())(),
            new (mock<IDialogService>())()
        );
        disposables.add(session);
        disposables.add(debugAdapter);

        return { debugAdapter, dbgr };
    }

    test('handles startDebugging request success', async () => {
        const { debugAdapter, dbgr } = createTestObjects();
        dbgr.startDebugging.returns(Promise.resolve(true));

        debugAdapter.sendRequestBody('startDebugging', {
            request: 'launch',
            configuration: { type: 'some-other-type' }
        });
        const response = await debugAdapter.waitForResponseFromClient('startDebugging');
        assert.strictEqual(response.command, 'startDebugging');
        assert.strictEqual(response.success, true);
    });

    test('handles startDebugging request failure', async () => {
        const { debugAdapter, dbgr } = createTestObjects();
        dbgr.startDebugging.returns(Promise.resolve(false));

        debugAdapter.sendRequestBody('startDebugging', {
            request: 'launch',
            configuration: { type: 'some-other-type' }
        });
        const response = await debugAdapter.waitForResponseFromClient('startDebugging');
        assert.strictEqual(response.command, 'startDebugging');
        assert.strictEqual(response.success, false);
    });
});
