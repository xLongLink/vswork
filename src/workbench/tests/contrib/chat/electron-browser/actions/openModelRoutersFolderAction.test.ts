/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { Schemas } from '@vswork/core/common/network.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { OpenModelRoutersFolderAction } from '../../../../../src/contrib/chat/electron-browser/actions/openModelRoutersFolderAction.js';
import { IPathService } from '../../../../../src/services/path/common/pathService.js';

suite('Open Model Routers Folder', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('shows the folder, creating it first, and a router inside it once it has one', async () => {
        const instantiationService = store.add(new TestInstantiationService());
        const fileService = store.add(new FileService(new NullLogService()));
        store.add(fileService.registerProvider(Schemas.file, store.add(new InMemoryFileSystemProvider())));
        const home = URI.file('/home/user');
        const shown: string[] = [];
        function userHome(options: { preferLocal: true }): URI;
        function userHome(options?: { preferLocal: boolean }): Promise<URI>;
        function userHome(options?: { preferLocal: boolean }): Promise<URI> | URI {
            return options?.preferLocal ? home : Promise.resolve(home);
        }
        instantiationService.stub(IFileService, fileService);
        instantiationService.stub(IPathService, upcastPartial<IPathService>({ userHome }));
        instantiationService.stub(
            INativeHostService,
            upcastPartial<INativeHostService>({
                showItemInFolder: (path) =>
                    asPromise(() => {
                        shown.push(path);
                    })
            })
        );
        const run = () =>
            instantiationService.invokeFunction((accessor) => new OpenModelRoutersFolderAction().run(accessor));
        const folder = joinPath(home, '.agents', 'model-routers');

        await run();
        const created = await fileService.exists(folder);
        const router = joinPath(folder, 'daily.model-router.yaml');
        await fileService.writeFile(router, VSBuffer.fromString('version: 1'));
        await run();

        assert.deepStrictEqual({ created, shown }, { created: true, shown: [folder.fsPath, router.fsPath] });
    });
});
