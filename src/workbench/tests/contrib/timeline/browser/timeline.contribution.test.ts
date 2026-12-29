/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IListService } from '@vswork/platform/list/browser/listService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { ITimelineService, TimelinePaneId } from '../../../../src/contrib/timeline/common/timeline.js';
import { IEditorService } from '../../../../src/services/editor/common/editorService.js';
import { IViewsService } from '../../../../src/services/views/common/viewsService.js';
import { TestEditorInput } from '../../../browser/workbenchTestServices.js';
import '../../../../src/contrib/timeline/browser/timeline.contribution.js';

suite('Open Timeline command', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    async function runCommand(options: { argument?: URI; activeEditor?: string }): Promise<string[]> {
        const disposables = new DisposableStore();
        try {
            const calls: string[] = [];
            const instantiationService = disposables.add(new TestInstantiationService());
            instantiationService.stub(IListService, upcastPartial<IListService>({ lastFocusedList: undefined }));
            instantiationService.stub(
                IEditorService,
                upcastPartial<IEditorService>({
                    activeEditor: options.activeEditor
                        ? disposables.add(new TestEditorInput(URI.file(options.activeEditor), 'testEditor'))
                        : undefined
                })
            );
            instantiationService.stub(
                IViewsService,
                upcastPartial<IViewsService>({
                    openView: (id) =>
                        asPromise(() => {
                            calls.push(`openView ${id}`);
                            return null;
                        })
                })
            );
            instantiationService.stub(
                ITimelineService,
                upcastPartial<ITimelineService>({
                    setUri: (uri) =>
                        asPromise(() => {
                            calls.push(`setUri ${uri?.path}`);
                        })
                })
            );

            await instantiationService.invokeFunction(
                CommandsRegistry.getCommand('files.openTimeline')!.handler,
                options.argument
            );
            return calls;
        } finally {
            disposables.dispose();
        }
    }

    test('resolves the resource from the argument or the active editor', async () => {
        assert.deepStrictEqual(
            {
                argument: await runCommand({
                    argument: URI.file('/workspace/argument.txt'),
                    activeEditor: '/workspace/active.txt'
                }),
                activeEditor: await runCommand({ activeEditor: '/workspace/active.txt' }),
                noResource: await runCommand({})
            },
            {
                argument: ['setUri /workspace/argument.txt'],
                activeEditor: ['setUri /workspace/active.txt'],
                noResource: [`openView ${TimelinePaneId}`]
            }
        );
    });
});
