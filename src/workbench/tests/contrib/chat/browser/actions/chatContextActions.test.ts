/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { registerChatContextActions } from '../../../../../src/contrib/chat/browser/actions/chatContextActions.js';
import { IChatExecuteActionContext } from '../../../../../src/contrib/chat/browser/actions/chatExecuteActions.js';
import { ChatAttachmentModel } from '../../../../../src/contrib/chat/browser/attachments/chatAttachmentModel.js';
import { IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { CHAT_ATTACH_CONTEXT_ACTION_ID } from '../../../../../src/contrib/chat/common/constants.js';
import { IEditorService } from '../../../../../src/services/editor/common/editorService.js';

suite('ChatContextActions', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('Add File to Chat attaches the given file, and replaces any open quick input with the context picker when there is no file to attach', async () => {
        store.add(registerChatContextActions());

        const log: string[] = [];
        const widget = upcastPartial<IChatWidget>({
            focusInput: () => {},
            attachmentModel: upcastPartial<ChatAttachmentModel>({
                addFile: (uri) =>
                    asPromise(() => {
                        log.push(`attach ${uri.path}`);
                    })
            })
        });

        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(
            IChatWidgetService,
            upcastPartial<IChatWidgetService>({
                lastFocusedWidget: undefined,
                revealWidget: () => Promise.resolve(widget)
            })
        );
        instantiationService.stub(
            IEditorService,
            upcastPartial<IEditorService>({ activeTextEditorControl: undefined, activeEditor: undefined })
        );
        instantiationService.stub(
            IQuickInputService,
            upcastPartial<IQuickInputService>({
                cancel: () =>
                    asPromise(() => {
                        log.push('cancel the open quick input');
                    })
            })
        );
        instantiationService.stub(
            ICommandService,
            upcastPartial<ICommandService>({
                executeCommand: (id: string, context: IChatExecuteActionContext) =>
                    asPromise(() => {
                        log.push(
                            `run ${id} for ${context.widget === widget ? 'the revealed widget' : 'another widget'}`
                        );
                        return undefined;
                    })
            })
        );

        const attachFile = CommandsRegistry.getCommand('workbench.action.chat.attachFile')!.handler;
        await instantiationService.invokeFunction(attachFile, URI.file('/workspace/file.ts'));
        await instantiationService.invokeFunction(attachFile);

        assert.deepStrictEqual(log, [
            'attach /workspace/file.ts',
            'cancel the open quick input',
            `run ${CHAT_ATTACH_CONTEXT_ACTION_ID} for the revealed widget`
        ]);
    });
});
