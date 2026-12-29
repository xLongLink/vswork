/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { McpToolCallUI } from '../../../../src/contrib/mcp/browser/mcpToolCallUI.js';
import {
    IMcpServer,
    IMcpService,
    IMcpTool,
    IMcpToolCallContext,
    McpConnectionState,
    McpServerCacheState,
    McpToolVisibility
} from '../../../../src/contrib/mcp/common/mcpTypes.js';
import { MCP } from '../../../../src/contrib/mcp/common/modelContextProtocol.js';

suite('McpToolCallUI', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('preserves local tool request metadata and app visibility checks', async () => {
        const calls: {
            args: Record<string, unknown>;
            context: IMcpToolCallContext | undefined;
            meta: MCP.RequestMetaObject | undefined;
        }[] = [];
        const tool = upcastPartial<IMcpTool>({
            definition: { name: 'correlation_probe', inputSchema: { type: 'object' } },
            visibility: McpToolVisibility.App,
            call: (args, context, _token, meta) =>
                asPromise(() => {
                    calls.push({ args, context, meta });
                    return { content: [] };
                })
        });
        const hiddenTool = upcastPartial<IMcpTool>({
            ...tool,
            definition: { name: 'model_only', inputSchema: { type: 'object' } },
            visibility: McpToolVisibility.Model
        });
        const server = upcastPartial<IMcpServer>({
            definition: { id: 'server', label: 'Server' },
            collection: { id: 'collection', label: 'Collection', order: 0 },
            start: () => asPromise(() => ({ state: McpConnectionState.Kind.Running })),
            connectionState: constObservable({ state: McpConnectionState.Kind.Running }),
            cacheState: constObservable(McpServerCacheState.Live),
            tools: constObservable([tool, hiddenTool])
        });
        const instantiationService = store.add(
            new TestInstantiationService(
                new ServiceCollection(
                    [IMcpService, upcastPartial<IMcpService>({ servers: constObservable([server]) })],
                    [IThemeService, new TestThemeService()]
                )
            )
        );
        const ui = store.add(
            instantiationService.createInstance(McpToolCallUI, {
                kind: 'local',
                serverDefinitionId: 'server',
                collectionId: 'collection',
                resourceUri: 'ui://probe/app'
            })
        );
        const meta = {
            'com.example/correlation-id': 'correlation-1',
            'com.example/context': { enabled: false, value: null }
        };
        await ui.callTool({ name: 'correlation_probe', arguments: { value: 42 }, _meta: meta }, CancellationToken.None);
        await ui.callTool({ name: 'correlation_probe', _meta: {} }, CancellationToken.None);
        await ui.callTool({ name: 'correlation_probe' }, CancellationToken.None);
        await assert.rejects(
            ui.callTool({ name: 'model_only', _meta: meta }, CancellationToken.None),
            /Tool not found on server/
        );
        assert.deepStrictEqual(calls, [
            { args: { value: 42 }, context: undefined, meta },
            { args: {}, context: undefined, meta: {} },
            { args: {}, context: undefined, meta: undefined }
        ]);
    });
});
