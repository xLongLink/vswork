/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import * as pfs from '@vswork/core/node/pfs.js';

import {
    IFileMatch,
    IProgressMessage,
    ISerializedFileMatch,
    ISerializedSearchSuccess,
    ITextQuery,
    resultIsMatch
} from '../common/search.js';
import { RipgrepTextSearchEngine } from './ripgrepTextSearchEngine.js';
import { NativeTextSearchManager } from './textSearchManager.js';

export class TextSearchEngineAdapter {
    constructor(
        private query: ITextQuery,
        private numThreads?: number
    ) {}

    async search(
        token: CancellationToken,
        onResult: (matches: ISerializedFileMatch[]) => void,
        onMessage: (message: IProgressMessage) => void
    ): Promise<ISerializedSearchSuccess> {
        if (
            (!this.query.folderQueries || !this.query.folderQueries.length) &&
            (!this.query.extraFileResources || !this.query.extraFileResources.length)
        ) {
            return { type: 'success', limitHit: false, stats: { type: 'searchProcess' }, messages: [] };
        }

        const pretendOutputChannel = {
            appendLine(msg: string) {
                onMessage({ message: msg });
            }
        };
        const textSearchManager = new NativeTextSearchManager(
            this.query,
            new RipgrepTextSearchEngine(pretendOutputChannel, this.numThreads),
            pfs
        );
        const result = await textSearchManager.search((matches) => {
            onResult(matches.map(fileMatchToSerialized));
        }, token);
        return { limitHit: result.limitHit ?? false, type: 'success', stats: result.stats, messages: result.messages };
    }
}

function fileMatchToSerialized(match: IFileMatch): ISerializedFileMatch {
    return {
        path: match.resource && match.resource.fsPath,
        results: match.results,
        numMatches: (match.results || []).reduce((sum, r) => {
            if (resultIsMatch(r)) {
                const m = r;
                return sum + m.rangeLocations.length;
            } else {
                return sum + 1;
            }
        }, 0)
    };
}
