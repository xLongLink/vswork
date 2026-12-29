/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { UriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentityService.js';

import { DebugModel } from '../../../../src/contrib/debug/common/debugModel.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import { TestFileService, TestStorageService } from '../../../common/workbenchTestServices.js';
import { MockDebugStorage } from '../common/mockDebug.js';

const fileService = new TestFileService();
export const mockUriIdentityService = new UriIdentityService(fileService);

export function createMockDebugModel(disposable: Pick<DisposableStore, 'add'>): DebugModel {
    const storage = disposable.add(new TestStorageService());
    const debugStorage = disposable.add(new MockDebugStorage(storage));
    return disposable.add(
        new DebugModel(
            debugStorage,
            upcastPartial<ITextFileService>({ isDirty: (_e: unknown) => false }),
            mockUriIdentityService,
            new NullLogService()
        )
    );
}
