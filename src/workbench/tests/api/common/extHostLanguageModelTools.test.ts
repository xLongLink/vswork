/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { CancellationError } from '@vswork/core/common/errors.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import type * as vscode from 'vscode';

import {
    MainThreadLanguageModelsShape,
    MainThreadLanguageModelToolsShape
} from '../../../src/api/common/extHost.protocol.js';
import { IExtHostAuthentication } from '../../../src/api/common/extHostAuthentication.js';
import { ExtHostLanguageModels } from '../../../src/api/common/extHostLanguageModels.js';
import { ExtHostLanguageModelTools } from '../../../src/api/common/extHostLanguageModelTools.js';
import {
    LanguageModelError,
    LanguageModelTextPart,
    LanguageModelToolResult
} from '../../../src/api/common/extHostTypes.js';
import { nullExtensionDescription } from '../../../src/services/extensions/common/extensions.js';
import { SingleProxyRPCProtocol } from './testRPCProtocol.js';

suite('ExtHostLanguageModelTools request model resolution', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    async function createTools(tool: vscode.LanguageModelTool<object>, resolutionError?: Error) {
        const selections: string[] = [];
        const modelProxy: Partial<MainThreadLanguageModelsShape> = {
            $registerLanguageModelProvider: () => {},
            $unregisterProvider: () => {},
            $selectChatModels: (selector) =>
                asPromise(() => {
                    selections.push(selector.vendor ?? 'default');
                    if (resolutionError) {
                        throw resolutionError;
                    }
                    return [];
                })
        };
        const models = store.add(
            new ExtHostLanguageModels(
                SingleProxyRPCProtocol(modelProxy),
                new NullLogService(),
                new (class extends mock<IExtHostAuthentication>() {})()
            )
        );
        store.add(
            models.registerLanguageModelChatProvider(nullExtensionDescription, 'test', {
                provideLanguageModelChatInformation: () =>
                    Promise.resolve([
                        {
                            id: 'available',
                            name: 'Available',
                            family: 'test',
                            version: '1',
                            maxInputTokens: 1000,
                            maxOutputTokens: 1000,
                            capabilities: {}
                        }
                    ]),
                provideLanguageModelChatResponse: () => {
                    return Promise.reject(new Error('Unexpected model request'));
                },
                provideTokenCount: () => Promise.resolve(0)
            })
        );
        await models.$provideLanguageModelChatInfo('test', { silent: true }, CancellationToken.None);
        const toolsProxy: Partial<MainThreadLanguageModelToolsShape> = {
            $getTools: () => Promise.resolve([]),
            $registerTool: () => {},
            $unregisterTool: () => {}
        };
        const tools = new ExtHostLanguageModelTools(SingleProxyRPCProtocol(toolsProxy), models);
        store.add(
            tools.registerTool(
                { ...nullExtensionDescription, enabledApiProposals: ['chatParticipantAdditions'] },
                'testTool',
                tool
            )
        );
        return {
            selections,
            invoke: (modelId?: string) =>
                tools.$invokeTool(
                    { callId: 'call', toolId: 'testTool', parameters: {}, modelId, context: undefined },
                    CancellationToken.None
                )
        };
    }

    for (const modelId of ['agent-host-copilotcli:claude-opus-5.5', 'remote-host:opaque-model', 'test/missing']) {
        test(`model-independent tool runs with unresolved ${modelId} without falling back`, async () => {
            const { invoke, selections } = await createTools({
                invoke: () =>
                    new LanguageModelToolResult([
                        new LanguageModelTextPart('["readAttemptComparison","completeAttemptComparison"]')
                    ])
            });
            const result = await invoke(modelId);
            assert.deepStrictEqual(
                { result, selections },
                {
                    result: {
                        content: [
                            {
                                kind: 'text',
                                value: '["readAttemptComparison","completeAttemptComparison"]',
                                audience: undefined
                            }
                        ],
                        toolResultMessage: undefined,
                        toolResultDetails: undefined,
                        toolMetadata: undefined,
                        toolResultError: undefined
                    },
                    selections: modelId === 'test/missing' ? ['test'] : []
                }
            );
        });

        test(`model-dependent tool still rejects unresolved ${modelId} without falling back`, async () => {
            const { invoke, selections } = await createTools({
                invoke: (options) =>
                    new LanguageModelToolResult([new LanguageModelTextPart(options.model?.id ?? 'default')])
            });
            await assert.rejects(
                invoke(modelId),
                (error) =>
                    error instanceof LanguageModelError &&
                    error.code === LanguageModelError.NotFound.name &&
                    error.message.includes(modelId)
            );
            assert.deepStrictEqual(selections, modelId === 'test/missing' ? ['test'] : []);
        });
    }

    for (const modelId of [undefined, 'test/available']) {
        test(`preserves ${modelId ?? 'absent'} tool model selection`, async () => {
            const { invoke, selections } = await createTools({
                invoke: (options) =>
                    new LanguageModelToolResult([new LanguageModelTextPart(options.model?.id ?? 'none')])
            });
            const result = await invoke(modelId);
            assert.deepStrictEqual(
                { result, selections },
                {
                    result: {
                        content: [{ kind: 'text', value: modelId ? 'available' : 'none', audience: undefined }],
                        toolResultMessage: undefined,
                        toolResultDetails: undefined,
                        toolMetadata: undefined,
                        toolResultError: undefined
                    },
                    selections: []
                }
            );
        });
    }

    for (const error of [new CancellationError(), LanguageModelError.NoPermissions('Permission denied')]) {
        test(`does not defer ${error.name} ${error.message} during model resolution`, async () => {
            let invoked = false;
            const { invoke } = await createTools(
                {
                    invoke: () => {
                        invoked = true;
                        return new LanguageModelToolResult([]);
                    }
                },
                error
            );
            await assert.rejects(invoke('test/missing'), (candidate) => candidate === error);
            assert.strictEqual(invoked, false);
        });
    }
});
