/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { IChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';

import { IMainProcessService } from '../../../src/ipc/common/mainProcessService.js';
import {
    METERED_CONNECTION_CHANNEL,
    MeteredConnectionCommand
} from '../../../src/meteredConnection/common/meteredConnectionIpc.js';
import { NativeMeteredConnectionService } from '../../../src/meteredConnection/electron-browser/meteredConnectionService.js';
import { TestConfigurationService } from '../../configuration/common/testConfigurationService.js';

class TestChannel implements IChannel {
    readonly calls: { command: string; argument: unknown }[] = [];

    call<T>(command: string, arg?: unknown, _cancellationToken?: CancellationToken): Promise<T> {
        this.calls.push({ command, argument: arg });
        return Promise.resolve(undefined as T);
    }

    listen<T>(_event: string, _arg?: unknown): Event<T> {
        return Event.None;
    }
}

suite('NativeMeteredConnectionService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('reports the initial browser connection state to the main process', () => {
        const channel = new TestChannel();
        const mainProcessService = new (class extends mock<IMainProcessService>() {
            override getChannel(channelName: string): IChannel {
                assert.strictEqual(channelName, METERED_CONNECTION_CHANNEL);
                return channel;
            }
        })();
        const configurationService = new TestConfigurationService();
        store.add(configurationService.onDidChangeConfigurationEmitter);

        store.add(new NativeMeteredConnectionService(() => true, configurationService, mainProcessService));

        assert.deepStrictEqual(channel.calls, [
            { command: MeteredConnectionCommand.SetIsBrowserConnectionMetered, argument: true }
        ]);
    });
});
