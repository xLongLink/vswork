/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IAgentConnection } from '@vswork/agents/common/agentService.js';
import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { localModelErrorActions } from '@vswork/platform/agentHost/common/localModel.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IOpenerService, OpenOptions } from '@vswork/platform/opener/common/opener.js';

import {
    getLocalModelErrorActionLabel,
    runLocalModelErrorAction
} from '../../../../../src/contrib/chat/browser/agentSessions/agentHost/localModelErrorActions.js';
import { ILocalModelService } from '../../../../../src/services/agentHost/common/localModelService.js';

suite('localModelErrorActions', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('every fix has one label and runs the same wherever the error shows; Get llama.cpp opens the directions in the browser', async () => {
        const calls: string[] = [];
        const connection = upcastPartial<IAgentConnection>({});
        const context = {
            connection,
            localModelService: upcastPartial<ILocalModelService>({
                retry: (_connection, operationId) => {
                    calls.push(`retry:${operationId}`);
                    return true;
                },
                start: () => {
                    calls.push('start');
                    return true;
                },
                stopPrevious: () => {
                    calls.push('stopPrevious');
                    return true;
                }
            }),
            commandService: upcastPartial<ICommandService>({
                executeCommand: (id: string, ...args: unknown[]) =>
                    asPromise(() => {
                        calls.push(`command:${id}:${args.join(',')}`);
                        return undefined;
                    })
            }),
            openerService: upcastPartial<IOpenerService>({
                open: (target: URI | string, options?: OpenOptions) =>
                    asPromise(() => {
                        calls.push(`open:${target.toString()}:${!!options?.openExternal}`);
                        return true;
                    })
            })
        };
        await runLocalModelErrorAction('retry', 'op-1', context);
        await runLocalModelErrorAction('retry', undefined, context);
        await runLocalModelErrorAction('stopPrevious', undefined, context);
        await runLocalModelErrorAction('openSettings', undefined, context);
        await runLocalModelErrorAction('getLlamaCpp', undefined, context);
        assert.deepStrictEqual(
            { labels: localModelErrorActions.map(getLocalModelErrorActionLabel), calls },
            {
                labels: ['Retry', 'Stop Previous Server', 'Open Settings', 'Get llama.cpp'],
                calls: [
                    'retry:op-1',
                    // An error of the active model's server has no operation: Retry loads it again, finding a llama.cpp installed since.
                    'start',
                    'stopPrevious',
                    'command:workbench.action.openSettings:@id:chat.copilot.localModel.llamaServerPath',
                    'open:https://github.com/ggml-org/llama.cpp/releases:true'
                ]
            }
        );
    });
});
