/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { ensureNoDisposablesAreLeakedInTestSuite, toResource } from '@vswork/core/tests/common/utils.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';

import { TextFileEditorModel } from '../../../../src/services/textfile/common/textFileEditorModel.js';
import { TextFileEditorModelManager } from '../../../../src/services/textfile/common/textFileEditorModelManager.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import {
    IWorkingCopyFileService,
    WorkingCopyFileService
} from '../../../../src/services/workingCopy/common/workingCopyFileService.js';
import { WorkingCopyService } from '../../../../src/services/workingCopy/common/workingCopyService.js';
import {
    TestNativeTextFileServiceWithEncodingOverrides,
    TestServiceAccessor,
    workbenchInstantiationService
} from '../../../electron-browser/workbenchTestServices.js';

suite('Files - NativeTextFileService', function () {
    const disposables = new DisposableStore();

    let service: ITextFileService;
    let instantiationService: IInstantiationService;

    setup(() => {
        instantiationService = workbenchInstantiationService(undefined, disposables);

        const logService = new NullLogService();
        const fileService = disposables.add(new FileService(logService));

        const fileProvider = disposables.add(new InMemoryFileSystemProvider());
        disposables.add(fileService.registerProvider(Schemas.file, fileProvider));

        const collection = new ServiceCollection();
        collection.set(IFileService, fileService);
        collection.set(
            IWorkingCopyFileService,
            disposables.add(
                new WorkingCopyFileService(
                    fileService,
                    disposables.add(new WorkingCopyService()),
                    instantiationService,
                    disposables.add(new UriIdentityService(fileService))
                )
            )
        );

        service = disposables.add(
            instantiationService.createChild(collection).createInstance(TestNativeTextFileServiceWithEncodingOverrides)
        );
        disposables.add(<TextFileEditorModelManager>service.files);
    });

    teardown(() => {
        disposables.clear();
    });

    test('shutdown joins on pending saves', async function () {
        const model: TextFileEditorModel = disposables.add(
            instantiationService.createInstance(
                TextFileEditorModel,
                toResource.call(this, '/path/index_async.txt'),
                'utf8',
                undefined
            )
        );

        await model.resolve();

        let pendingSaveAwaited = false;
        model
            .save()
            .then(() => (pendingSaveAwaited = true))
            .catch(onUnexpectedError);

        const accessor = instantiationService.createInstance(TestServiceAccessor);
        accessor.lifecycleService.fireShutdown();

        assert.ok(accessor.lifecycleService.shutdownJoiners.length > 0);
        await Promise.all(accessor.lifecycleService.shutdownJoiners);

        assert.strictEqual(pendingSaveAwaited, true);
    });

    ensureNoDisposablesAreLeakedInTestSuite();
});
