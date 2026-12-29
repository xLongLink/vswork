/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { testWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';

import { IToolInvocation } from '../../../../../src/contrib/chat/common/tools/languageModelToolsService.js';
import { TaskRunSource } from '../../../../../src/contrib/tasks/common/tasks.js';
import { ITaskService, Task } from '../../../../../src/contrib/tasks/common/taskService.js';
import { ITerminalService } from '../../../../../src/contrib/terminal/browser/terminal.js';
import {
    RunTaskTool,
    RunTaskToolData
} from '../../../../../src/contrib/terminalContrib/chatAgentTools/browser/tools/task/runTaskTool.js';

suite('RunTaskTool', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    const folder = URI.file('/workspace');
    const sessionResource = URI.parse('vscode-chat-session://test');
    const parameters = { id: 'shell: build', workspaceFolder: folder.fsPath };
    const progress = { report: () => {} };

    function createTool(tasksService: ITaskService): RunTaskTool {
        return new RunTaskTool(
            tasksService,
            NullTelemetryService,
            upcastPartial<ITerminalService>({ instances: [] }),
            new TestConfigurationService({ tasks: { tasks: [{ label: 'build', type: 'shell' }] } }),
            new (mock<IInstantiationService>())()
        );
    }

    function invocation(context: IToolInvocation['context']): IToolInvocation {
        return {
            callId: 'call',
            toolId: RunTaskToolData.id,
            parameters,
            originatingChatResource: sessionResource,
            context
        };
    }

    test('requires chat context and runs a configured task when context is provided', () =>
        runWithFakedTimers({}, async () => {
            const task = upcastPartial<Task>({ _label: 'build', configurationProperties: {} });
            const workspaceFolder = testWorkspace(folder).folders[0];
            const runs: { task: Task | undefined; source: TaskRunSource | undefined }[] = [];
            const tool = createTool(
                upcastPartial<ITaskService>({
                    getWorkspaceTasks: () =>
                        asPromise(
                            () =>
                                new Map([
                                    [
                                        folder.toString(),
                                        {
                                            workspaceFolder,
                                            set: { tasks: [task] },
                                            configurations: undefined,
                                            hasErrors: false
                                        }
                                    ]
                                ])
                        ),
                    getActiveTasks: () => Promise.resolve([]),
                    getBusyTasks: () => Promise.resolve([]),
                    run: (task, _options, source) =>
                        asPromise(() => {
                            runs.push({ task, source });
                            return undefined;
                        }),
                    getTerminalsForTasks: () => []
                })
            );

            const prepared = await tool.prepareToolInvocation(
                { toolCallId: 'call', parameters, chatSessionResource: sessionResource },
                CancellationToken.None
            );
            const result = await tool.invoke(
                invocation({ sessionResource }),
                () => Promise.resolve(0),
                progress,
                CancellationToken.None
            );

            assert.deepStrictEqual(
                {
                    requiresChatContext: RunTaskToolData.requiresChatContext,
                    requestedApproval: !!prepared?.confirmationMessages?.title,
                    runs,
                    error: result.toolResultError
                },
                {
                    requiresChatContext: true,
                    requestedApproval: true,
                    runs: [{ task, source: TaskRunSource.ChatAgent }],
                    error: undefined
                }
            );
        }));

    test('fails without a live invocation context even when its origin is known', async () => {
        const tool = createTool(new (mock<ITaskService>())());
        const result = await tool.invoke(
            invocation(undefined),
            () => Promise.resolve(0),
            progress,
            CancellationToken.None
        );

        assert.strictEqual(result.toolResultError, 'This task tool requires a live chat request.');
    });
});
