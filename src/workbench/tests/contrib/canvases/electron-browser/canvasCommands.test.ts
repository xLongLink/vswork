/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { ICanvasReference } from '../../../../src/common/canvasReference.js';
import { ICanvasService, REVEAL_CANVAS_COMMAND_ID } from '../../../../src/contrib/canvases/common/canvas.js';
import { registerCanvasCommands } from '../../../../src/contrib/canvases/electron-browser/canvasCommands.js';

suite('CanvasCommands', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('reveals the referenced canvas through the canvas service', async () => {
        const reference: ICanvasReference = {
            providerId: 'local/copilotcli',
            session: URI.parse('ahp-session:/42'),
            chat: URI.parse('ahp-session:/42/chats/main'),
            canvas: URI.parse('agent-host-canvas:/preview')
        };
        const revealed: ICanvasReference[] = [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(
            ICanvasService,
            upcastPartial<ICanvasService>({
                revealCanvas: (canvas) =>
                    asPromise(() => {
                        revealed.push(canvas);
                    })
            })
        );
        store.add(registerCanvasCommands());
        const command = CommandsRegistry.getCommand(REVEAL_CANVAS_COMMAND_ID);
        assert.ok(command);

        await instantiationService.invokeFunction((accessor) => command.handler(accessor, reference));

        assert.deepStrictEqual(revealed, [reference]);
    });
});
