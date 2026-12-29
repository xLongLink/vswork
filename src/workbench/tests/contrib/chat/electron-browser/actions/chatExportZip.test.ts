/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IFileDialogService, ISaveDialogOptions } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import { IChatService } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { IChatViewModel } from '../../../../../src/contrib/chat/common/model/chatViewModel.js';
import { registerChatExportZipAction } from '../../../../../src/contrib/chat/electron-browser/actions/chatExportZip.js';
import { ISCMService } from '../../../../../src/contrib/scm/common/scm.js';

suite('Chat Export Zip', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('only allows saving to the local file system', async () => {
        const instantiationService = store.add(new TestInstantiationService());
        let defaultFilePathScheme: string | undefined;
        let dialogOptions: ISaveDialogOptions | undefined;
        instantiationService.stub(
            IChatWidgetService,
            upcastPartial<IChatWidgetService>({
                lastFocusedWidget: upcastPartial<IChatWidget>({ viewModel: upcastPartial<IChatViewModel>({}) })
            })
        );
        instantiationService.stub(
            IFileDialogService,
            upcastPartial<IFileDialogService>({
                defaultFilePath: (schemeFilter) =>
                    asPromise(() => {
                        defaultFilePathScheme = schemeFilter;
                        return URI.file('/local');
                    }),
                showSaveDialog: (options) =>
                    asPromise(() => {
                        dialogOptions = options;
                        return undefined;
                    })
            })
        );
        instantiationService.stub(IChatService, upcastPartial<IChatService>({}));
        instantiationService.stub(INativeHostService, upcastPartial<INativeHostService>({}));
        instantiationService.stub(INotificationService, upcastPartial<INotificationService>({}));
        instantiationService.stub(ISCMService, upcastPartial<ISCMService>({}));
        instantiationService.stub(IFileService, upcastPartial<IFileService>({}));

        store.add(registerChatExportZipAction());
        await instantiationService.invokeFunction(
            CommandsRegistry.getCommand('workbench.action.chat.exportAsZip')!.handler
        );

        assert.deepStrictEqual(
            { defaultFilePathScheme, dialogOptions },
            {
                defaultFilePathScheme: Schemas.file,
                dialogOptions: {
                    defaultUri: URI.file('/local/chat.zip'),
                    filters: [{ name: 'Zip Archive', extensions: ['zip'] }],
                    availableFileSystems: [Schemas.file]
                }
            }
        );
    });
});
