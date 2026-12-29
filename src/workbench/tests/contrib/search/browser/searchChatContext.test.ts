/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import {
    MAX_CHAT_FILE_COMPLETION_RESULTS,
    searchFilesAndFolders
} from '../../../../src/contrib/search/browser/searchChatContext.js';
import { IFileQuery, ISearchService } from '../../../../src/services/search/common/search.js';

suite('Search Chat Context', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('limits file completion search results', async () => {
        const instantiationService = store.add(new TestInstantiationService());
        let actualMaxResults: number | undefined;
        instantiationService.stub(ISearchService, {
            fileSearch: (query: IFileQuery) =>
                asPromise(() => {
                    actualMaxResults = query.maxResults;
                    return { results: [], messages: [] };
                })
        });

        await searchFilesAndFolders(
            URI.file('/workspace'),
            'file',
            true,
            CancellationToken.None,
            undefined,
            new TestConfigurationService(),
            instantiationService.get(ISearchService),
            MAX_CHAT_FILE_COMPLETION_RESULTS
        );

        assert.strictEqual(actualMaxResults, 100);
    });
});
