/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { ResourceMap } from '@vswork/core/common/map.js';
import { cloneAndChange } from '@vswork/core/common/objects.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { createInMemoryFileService } from '@vswork/platform/tests/files/common/inMemoryFileService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import {
    ChatEditingSessionStorage,
    IChatEditingSessionStop,
    StoredSessionState
} from '../../../../../src/contrib/chat/browser/chatEditing/chatEditingSessionStorage.js';
import { ChatEditingSnapshotTextModelContentProvider } from '../../../../../src/contrib/chat/browser/chatEditing/chatEditingTextModelContentProviders.js';
import {
    ISnapshotEntry,
    ModifiedFileEntryState
} from '../../../../../src/contrib/chat/common/editing/chatEditingService.js';
import { LocalChatSessionUri } from '../../../../../src/contrib/chat/common/model/chatUri.js';
import { TestEnvironmentService } from '../../../../browser/workbenchTestServices.js';

suite('ChatEditingSessionStorage', () => {
    const ds = ensureNoDisposablesAreLeakedInTestSuite();
    const sessionResource = URI.parse('chat://test-session');
    let fs: FileService;
    let storage: TestChatEditingSessionStorage;
    let workspaceContextService: IWorkspaceContextService;

    class TestChatEditingSessionStorage extends ChatEditingSessionStorage {
        public get storageLocation() {
            return super._getStorageLocation();
        }
    }

    setup(() => {
        fs = createInMemoryFileService(ds, TestEnvironmentService.workspaceStorageHome.scheme);
        workspaceContextService = { getWorkspace: () => ({ id: 'workspaceId' }) } as IWorkspaceContextService;

        storage = new TestChatEditingSessionStorage(
            sessionResource,
            fs,
            TestEnvironmentService,
            new NullLogService(),
            workspaceContextService
        );
    });

    function makeStop(requestId: string | undefined, before: string, after: string): IChatEditingSessionStop {
        const stopId = generateUuid();
        const resource = URI.file('/foo.js');
        return {
            stopId,
            entries: new ResourceMap([
                [
                    resource,
                    {
                        resource,
                        languageId: 'javascript',
                        snapshotUri: ChatEditingSnapshotTextModelContentProvider.getSnapshotFileURI(
                            sessionResource,
                            requestId,
                            stopId,
                            resource.path,
                            resource.scheme,
                            resource.authority
                        ),
                        original: `contents${before}}`,
                        current: `contents${after}`,
                        state: ModifiedFileEntryState.Modified,
                        telemetryInfo: {
                            agentId: 'agentId',
                            command: 'cmd',
                            requestId: generateUuid(),
                            result: undefined,
                            sessionResource: sessionResource,
                            modelId: undefined,
                            modeId: undefined,
                            applyCodeBlockSuggestionId: undefined,
                            feature: undefined
                        }
                    } satisfies ISnapshotEntry
                ]
            ])
        };
    }

    function generateState(): StoredSessionState {
        const initialFileContents = new ResourceMap<string>();
        for (let i = 0; i < 10; i++) {
            initialFileContents.set(URI.file(`/foo${i}.js`), `fileContents${Math.floor(i / 2)}`);
        }

        return { initialFileContents, recentSnapshot: makeStop(undefined, 'd', 'e'), timeline: undefined };
    }

    test('state is empty initially', async () => {
        const s = await storage.restoreState();
        assert.strictEqual(s, undefined);
    });

    test('rejects session IDs that escape the storage root', () => {
        const maliciousStorage = new TestChatEditingSessionStorage(
            LocalChatSessionUri.forSession('../../../outside'),
            fs,
            TestEnvironmentService,
            new NullLogService(),
            workspaceContextService
        );

        assert.throws(() => maliciousStorage.storageLocation, /Invalid chat session ID/);
    });

    test('round trips state', async () => {
        const original = generateState();
        await storage.storeState(original);

        const changer = (x: unknown): unknown => {
            if (typeof x === 'object' && x && 'isDeleted' in x && x.isDeleted === undefined) {
                delete x.isDeleted;
            }
            return URI.isUri(x)
                ? x.toString()
                : x instanceof Map
                  ? cloneAndChange([...x.values()], changer)
                  : undefined;
        };

        const restored = await storage.restoreState();
        assert.deepStrictEqual(cloneAndChange(restored, changer), cloneAndChange(original, changer));
    });

    test('clears state', async () => {
        await storage.storeState(generateState());
        await storage.clearState();
        const s = await storage.restoreState();
        assert.strictEqual(s, undefined);
    });

    test('does not write a folder for an empty state', async () => {
        const emptyState: StoredSessionState = {
            initialFileContents: new ResourceMap<string>(),
            recentSnapshot: { stopId: undefined, entries: new ResourceMap<ISnapshotEntry>() },
            timeline: {
                checkpoints: [
                    {
                        checkpointId: generateUuid(),
                        requestId: undefined,
                        undoStopId: undefined,
                        epoch: 0,
                        label: 'Initial State'
                    }
                ],
                currentEpoch: 1,
                fileBaselines: [],
                operations: [],
                epochCounter: 1
            }
        };

        await storage.storeState(emptyState);
        const writtenWhenEmpty = await fs.exists(storage.storageLocation);

        await storage.storeState(generateState());
        await storage.storeState(emptyState);
        const keptAfterEmptied = await fs.exists(storage.storageLocation);

        assert.deepStrictEqual(
            { writtenWhenEmpty, keptAfterEmptied },
            { writtenWhenEmpty: false, keptAfterEmptied: false }
        );
    });
});
