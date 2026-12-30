/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as fs from 'fs';
import { tmpdir } from 'os';

import { Event } from '@vswork/core/common/event.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import { Promises } from '@vswork/core/node/pfs.js';
import { IChannel, ProxyChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { getRandomTestPath } from '@vswork/core/tests/node/testUtils.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { IMainProcessService } from '@vswork/platform/ipc/common/mainProcessService.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { getWorkspaceIdentifier } from '@vswork/platform/workspaces/common/workspaceIdentifier.js';

import { UnusedWorkspaceStorageDataCleaner } from '../../../../src/electron-utility/sharedProcess/contrib/storageDataCleaner.js';

suite('UnusedWorkspaceStorageDataCleaner', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    let testDir: string;

    setup(async () => {
        testDir = getRandomTestPath(tmpdir(), 'vsctests', 'storageDataCleaner');
        await fs.promises.mkdir(testDir, { recursive: true });
    });

    teardown(async () => {
        await Promises.rm(testDir);
    });

    test('preserves agents window workspace storage', async () => {
        const agentSessionsWorkspace = URI.file(join(testDir, 'agent-sessions.code-workspace'));
        const agentsWindowFolder = getWorkspaceIdentifier(agentSessionsWorkspace).id;
        const md5LikeFolder = '0'.repeat(32); // simulates a real (non-empty) workspace
        const otherEmptyFolder = 'random-empty-id';

        const workspaceStorageHome = join(testDir, 'workspaceStorage');
        await fs.promises.mkdir(workspaceStorageHome);
        for (const folder of [agentsWindowFolder, md5LikeFolder, 'ext-dev', otherEmptyFolder]) {
            await fs.promises.mkdir(join(workspaceStorageHome, folder));
        }

        const environmentService = {
            workspaceStorageHome: URI.file(workspaceStorageHome).with({ scheme: Schemas.file }),
            agentSessionsWorkspace
        } as INativeEnvironmentService;

        const nativeHostService = {
            getWindows: () => Promise.resolve([])
        } as Partial<INativeHostService> as INativeHostService;

        const storage = ProxyChannel.fromService({ isUsed: () => false }, disposables.add(new DisposableStore()));
        const stubChannel: IChannel = {
            call: (command, arg) => storage.call(undefined, command, arg),
            listen: () => Event.None
        };
        const mainProcessService: IMainProcessService = {
            _serviceBrand: undefined,
            getChannel: () => stubChannel,
            registerChannel: () => {}
        };

        const cleaner = disposables.add(
            new UnusedWorkspaceStorageDataCleaner(
                environmentService,
                new NullLogService(),
                nativeHostService,
                mainProcessService
            )
        );
        await cleaner.cleanUpStorage();

        const remaining = (await Promises.readdir(workspaceStorageHome)).sort();
        assert.deepStrictEqual(remaining, [agentsWindowFolder, md5LikeFolder, 'ext-dev'].sort());
    });
});
