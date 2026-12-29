/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { isCancellationError } from '@vswork/core/common/errors.js';
import { readImageDimensions } from '@vswork/core/common/image.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    IConfigurationChangeEvent,
    IConfigurationService
} from '@vswork/platform/configuration/common/configuration.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import {
    ILanguageModelToolsService,
    IToolImpl,
    IToolResult
} from '@vswork/workbench/contrib/chat/common/tools/languageModelToolsService.js';
import { AGENT_SESSIONS_APPEARANCE_TOOLS_ENABLED_SETTING } from '@vswork/workbench/contrib/sessions/common/chatConstants.js';
import { IHostService } from '@vswork/workbench/services/host/browser/host.js';

import {
    ScreenshotWindowTool,
    ScreenshotWindowToolContribution,
    ScreenshotWindowToolId
} from '../../../../src/contrib/chat/browser/screenshotWindowTool.js';

suite('Sessions - Screenshot Window tool', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    const captureError = 'The window could not be captured. It may be minimized or hidden.';

    async function createJpeg(width: number, height: number): Promise<VSBuffer> {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        assert.ok(context);
        context.fillStyle = '#336699';
        context.fillRect(0, 0, width, height);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg' });
        return VSBuffer.wrap(new Uint8Array(await blob.arrayBuffer()));
    }

    function createConfiguration(enabled: boolean): TestConfigurationService {
        const configuration = new TestConfigurationService({
            [AGENT_SESSIONS_APPEARANCE_TOOLS_ENABLED_SETTING]: enabled
        });
        disposables.add(configuration.onDidChangeConfigurationEmitter);
        return configuration;
    }

    function invokeTool(tool: IToolImpl, token = CancellationToken.None): Promise<IToolResult> {
        return tool.invoke(
            { toolId: ScreenshotWindowToolId, callId: 'screenshot', parameters: {}, context: undefined },
            () => Promise.resolve(0),
            { report: () => {} },
            token
        );
    }

    function invoke(
        getScreenshot: () => Promise<VSBuffer | undefined>,
        token = CancellationToken.None
    ): Promise<IToolResult> {
        return invokeTool(
            new ScreenshotWindowTool(
                upcastPartial<IHostService>({ getScreenshot }),
                createConfiguration(true),
                new NullLogService()
            ),
            token
        );
    }

    function describe(result: IToolResult) {
        return {
            content: result.content.map((part) =>
                part.kind === 'data'
                    ? {
                          kind: part.kind,
                          mimeType: part.value.mimeType,
                          image: readImageDimensions(part.value.data) ?? part.value.data.toString()
                      }
                    : part
            ),
            toolResultError: result.toolResultError
        };
    }

    test('returns the capture as a JPEG downscaled like image attachments, with the window size', async () => {
        const windowSize = `The window is ${mainWindow.innerWidth}x${mainWindow.innerHeight} CSS pixels.`;
        const results = [
            describe(await invoke(() => createJpeg(1600, 1000))),
            describe(await invoke(() => createJpeg(400, 300))),
            describe(await invoke(() => asPromise(() => VSBuffer.fromString('undecodable capture'))))
        ];

        assert.deepStrictEqual(results, [
            {
                content: [
                    { kind: 'text', value: `Screenshot of the whole window at 1229x768 pixels. ${windowSize}` },
                    { kind: 'data', mimeType: 'image/jpeg', image: { width: 1229, height: 768 } }
                ],
                toolResultError: undefined
            },
            {
                content: [
                    { kind: 'text', value: `Screenshot of the whole window at 400x300 pixels. ${windowSize}` },
                    { kind: 'data', mimeType: 'image/jpeg', image: { width: 400, height: 300 } }
                ],
                toolResultError: undefined
            },
            {
                content: [
                    { kind: 'text', value: `Screenshot of the whole window. ${windowSize}` },
                    { kind: 'data', mimeType: 'image/jpeg', image: 'undecodable capture' }
                ],
                toolResultError: undefined
            }
        ]);
    });

    test('reports an error when the window cannot be captured', async () => {
        const results = [
            describe(await invoke(() => Promise.resolve(undefined))),
            describe(await invoke(() => asPromise(() => VSBuffer.alloc(0)))),
            describe(
                await invoke(() => {
                    return Promise.reject(new Error('Capture failed'));
                })
            )
        ];

        assert.deepStrictEqual(
            results,
            Array.from({ length: 3 }, () => ({
                content: [{ kind: 'text', value: `Error: ${captureError}` }],
                toolResultError: captureError
            }))
        );
    });

    test('stops when cancelled during the capture', async () => {
        const source = disposables.add(new CancellationTokenSource());
        await assert.rejects(
            invoke(async () => {
                source.cancel();
                return createJpeg(400, 300);
            }, source.token),
            isCancellationError
        );
    });

    test('rejects a stale invocation without capturing when disabled', async () => {
        const tool = new ScreenshotWindowTool(
            upcastPartial<IHostService>({
                getScreenshot: () => {
                    throw new Error('A disabled tool must not capture the window.');
                }
            }),
            createConfiguration(false),
            new NullLogService()
        );

        await assert.rejects(invokeTool(tool), {
            message: `Appearance tools are disabled by ${AGENT_SESSIONS_APPEARANCE_TOOLS_ENABLED_SETTING}.`
        });
    });

    test('registers only while the appearance tools are enabled', async () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        const configuration = createConfiguration(false);
        instantiationService.stub(IConfigurationService, configuration);
        instantiationService.stub(IHostService, {});
        instantiationService.stub(ILogService, new NullLogService());
        const tools = new Set<string>();
        instantiationService.stub(ILanguageModelToolsService, {
            registerTool: (data) => {
                tools.add(data.id);
                return toDisposable(() => tools.delete(data.id));
            }
        });
        const contribution = disposables.add(instantiationService.createInstance(ScreenshotWindowToolContribution));
        const registered = [tools.has(ScreenshotWindowToolId)];
        const setEnabled = async (value: boolean) => {
            await configuration.setUserConfiguration(AGENT_SESSIONS_APPEARANCE_TOOLS_ENABLED_SETTING, value);
            configuration.onDidChangeConfigurationEmitter.fire(
                upcastPartial<IConfigurationChangeEvent>({
                    affectsConfiguration: (key) => key === AGENT_SESSIONS_APPEARANCE_TOOLS_ENABLED_SETTING
                })
            );
            registered.push(tools.has(ScreenshotWindowToolId));
        };
        await setEnabled(true);
        await setEnabled(false);
        await setEnabled(true);
        contribution.dispose();
        registered.push(tools.has(ScreenshotWindowToolId));

        assert.deepStrictEqual(registered, [false, true, false, true, false]);
    });
});
