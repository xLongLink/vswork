/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    FileChangesEvent,
    FileChangeType,
    FileOperation,
    FileOperationEvent,
    IFileService
} from '@vswork/platform/files/common/files.js';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import {
    ExternalChangeObserver,
    TerminalAgentObserver
} from '../../../../src/contrib/aiToolUsage/browser/aiToolUsageObservers.js';
import { AiTool } from '../../../../src/contrib/aiToolUsage/common/aiToolUsage.js';
import { AiToolUsagePeriod } from '../../../../src/contrib/aiToolUsage/common/aiToolUsagePeriod.js';
import { IChatService } from '../../../../src/contrib/chat/common/chatService/chatService.js';
import {
    ISCMProvider,
    ISCMRepository,
    ISCMResource,
    ISCMResourceGroup,
    ISCMService
} from '../../../../src/contrib/scm/common/scm.js';
import { IHostService } from '../../../../src/services/host/browser/host.js';

suite('AI Tool Usage - ExternalChangeObserver', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    /** An observer over one repository per root, with Claude Code running in the terminal. */
    function setup(...roots: string[]) {
        const onDidFilesChange = store.add(new Emitter<FileChangesEvent>());
        const onDidRunOperation = store.add(new Emitter<FileOperationEvent>());
        const onDidChangeFocus = store.add(new Emitter<boolean>());
        let hasFocus = false;
        const repositories = roots.map((root) => {
            const workingTree: ISCMResource[] = [];
            const onDidChangeResources = store.add(new Emitter<void>());
            const provider = upcastPartial<ISCMProvider>({
                rootUri: URI.file(root),
                groups: [upcastPartial<ISCMResourceGroup>({ resources: workingTree })],
                onDidChangeResources: onDidChangeResources.event,
                historyProvider: constObservable(undefined)
            });
            return { workingTree, onDidChangeResources, repository: upcastPartial<ISCMRepository>({ provider }) };
        });
        const period = store.add(new AiToolUsagePeriod(() => Date.now(), store.add(new InMemoryStorageService())));
        void period.setRecording(true);
        store.add(
            new ExternalChangeObserver(
                period,
                upcastPartial<TerminalAgentObserver>({ runningTools: new Set([AiTool.ClaudeCode]) }),
                upcastPartial<IFileService>({
                    onDidRunOperation: onDidRunOperation.event,
                    onDidFilesChange: onDidFilesChange.event
                }),
                upcastPartial<IWorkspaceContextService>({ isInsideWorkspace: () => true }),
                upcastPartial<ISCMService>({
                    repositories: repositories.map((r) => r.repository),
                    onDidAddRepository: Event.None,
                    onDidRemoveRepository: Event.None
                }),
                upcastPartial<IChatService>({ requestInProgressObs: constObservable(false) }),
                upcastPartial<IHostService>({
                    get hasFocus() {
                        return hasFocus;
                    },
                    onDidChangeFocus: onDidChangeFocus.event
                })
            )
        );
        return {
            period,
            bursts: async () => (await period.read()).externalChangeBursts,
            change: (resource: URI) =>
                onDidFilesChange.fire(new FileChangesEvent([{ resource, type: FileChangeType.UPDATED }], false)),
            save: (resource: URI) => onDidRunOperation.fire(new FileOperationEvent(resource, FileOperation.WRITE)),
            /** The repository at `index` lists `listed` as its changed files. */
            refresh: (index: number, ...listed: URI[]) => {
                const { workingTree, onDidChangeResources } = repositories[index];
                workingTree.splice(
                    0,
                    workingTree.length,
                    ...listed.map((sourceUri) => upcastPartial<ISCMResource>({ sourceUri }))
                );
                onDidChangeResources.fire();
            },
            focus: (focused: boolean) => {
                hasFocus = focused;
                onDidChangeFocus.fire(focused);
            }
        };
    }

    test('counts agent bursts once source control lists them, and drops checkouts and pulls', () =>
        runWithFakedTimers({}, async () => {
            const file = URI.file('/work/src/search.ts');
            const readme = URI.file('/work/README.md');
            const pulled = URI.file('/work/src/pulled.ts');
            const { period, bursts: getBursts, change, refresh, focus } = setup('/work');
            const bursts: number[] = [];
            const record = async () => bursts.push(await getBursts());

            // An agent writes while VS Code is in the background, so git has not refreshed yet.
            change(file);
            await timeout(6000);
            await record();
            // The user focuses VS Code to review and git lists the change.
            focus(true);
            refresh(0, file);
            await record();
            // A checkout rewrites a file but leaves no change behind once git refreshes.
            change(readme);
            await timeout(1000);
            refresh(0, file);
            await timeout(6000);
            refresh(0, file, readme);
            await record();
            // A pull in the background changes a file that stays unchanged for git, so focusing does not list it.
            focus(false);
            change(pulled);
            await timeout(6000);
            focus(true);
            await timeout(16000);
            refresh(0, file, readme, pulled);
            await record();

            assert.deepStrictEqual(
                { bursts, evidence: (await period.read()).evidence },
                { bursts: [0, 1, 1, 1], evidence: { [AiTool.ClaudeCode]: { externalChanges: 1 } } }
            );
        }));

    test('waits for the repository of a burst, not another repository, to refresh', () =>
        runWithFakedTimers({}, async () => {
            const file = URI.file('/frontend/src/search.ts');
            const { bursts, change, refresh } = setup('/frontend', '/backend');

            change(file);
            await timeout(1000);
            refresh(1);
            await timeout(6000);
            refresh(0, file);

            assert.strictEqual(await bursts(), 1);
        }));

    test('does not count a VS Code save that the file watcher reports before the save finishes', () =>
        runWithFakedTimers({}, async () => {
            const file = URI.file('/work/src/search.ts');
            const { bursts, change, save, refresh } = setup('/work');

            change(file);
            save(file);
            await timeout(6000);
            refresh(0, file);

            assert.strictEqual(await bursts(), 0);
        }));
});
