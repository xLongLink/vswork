/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { memoize } from '@vswork/core/common/decorators.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { revive } from '@vswork/core/common/marshalling.js';
import { FileAccess, Schemas } from '@vswork/core/common/network.js';
import { basename, joinPath } from '@vswork/core/common/resources.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IWebWorkerClient, logOnceWebWorkerWarning } from '@vswork/core/common/worker/webWorker.js';
import { localize } from '@vswork/core/nls.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { HTMLFileSystemProvider } from '@vswork/platform/files/browser/htmlFileSystemProvider.js';
import { WebFileSystemAccess } from '@vswork/platform/files/browser/webFileSystemAccess.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { WebWorkerDescriptor } from '@vswork/platform/webWorker/browser/webWorkerDescriptor.js';
import { IWebWorkerService } from '@vswork/platform/webWorker/browser/webWorkerService.js';

import type { IWorkbenchConstructionOptions } from '../../../browser/web.api.js';
import { IEditorService } from '../../editor/common/editorService.js';
import { IBrowserWorkbenchEnvironmentService } from '../../environment/browser/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { ILocalFileSearchWorker, LocalFileSearchWorkerHost } from '../common/localFileSearchWorkerTypes.js';
import {
    IFileMatch,
    IFileQuery,
    ISearchComplete,
    ISearchProgressItem,
    ISearchResultProvider,
    ISearchService,
    isFilePatternMatch,
    ITextQuery,
    OneLineRange,
    QueryGlobTester,
    SearchProviderType,
    TextSearchCompleteMessageType,
    TextSearchMatch
} from '../common/search.js';
import { SearchService } from '../common/searchService.js';

export class RemoteSearchService extends SearchService {
    constructor(
        @IModelService modelService: IModelService,
        @IEditorService editorService: IEditorService,
        @ITelemetryService telemetryService: ITelemetryService,
        @ILogService logService: ILogService,
        @IExtensionService extensionService: IExtensionService,
        @IFileService fileService: IFileService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IBrowserWorkbenchEnvironmentService environment: IBrowserWorkbenchEnvironmentService
    ) {
        super(
            modelService,
            editorService,
            telemetryService,
            logService,
            extensionService,
            fileService,
            uriIdentityService
        );
        const searchProvider = this.instantiationService.createInstance(LocalFileSearchWorkerClient);
        this.registerSearchResultProvider(Schemas.file, SearchProviderType.file, searchProvider);
        this.registerSearchResultProvider(Schemas.file, SearchProviderType.text, searchProvider);
        const workspace = environment.options?.workspaceSearch;
        if (workspace) {
            const provider = new WorkspaceSearch(workspace);
            this.registerSearchResultProvider('vswork', SearchProviderType.file, provider);
            this.registerSearchResultProvider('vswork', SearchProviderType.text, provider);
        }
    }
}

class WorkspaceSearch implements ISearchResultProvider {
    constructor(private readonly find: NonNullable<IWorkbenchConstructionOptions['workspaceSearch']>) {}

    async clearCache(): Promise<void> {}

    fileSearch(query: IFileQuery, token?: CancellationToken): Promise<ISearchComplete> {
        return this.search(query, token);
    }

    textSearch(query: ITextQuery, progress?: (result: ISearchProgressItem) => void, token?: CancellationToken) {
        return this.search(query, token, progress);
    }

    private async search(
        query: IFileQuery | ITextQuery,
        token?: CancellationToken,
        progress?: (result: ISearchProgressItem) => void
    ) {
        const results: IFileMatch[] = [];
        let count = 0;
        let limitHit = false;
        for (const folder of query.folderQueries) {
            if (token?.isCancellationRequested) {
                break;
            }
            const tester = new QueryGlobTester(query, folder);
            const found = await this.find(
                folder.folder,
                'contentPattern' in query ? query.contentPattern : undefined,
                !folder.disregardIgnoreFiles,
                'filePattern' in query && !query.shouldGlobMatchFilePattern ? query.filePattern : undefined
            );
            limitHit ||= found.limited;
            const matches = new Map<string, IFileMatch>();
            for (const hit of found.hits) {
                if (token?.isCancellationRequested) {
                    break;
                }
                const resource = joinPath(folder.folder, hit.path);
                if (!tester.includedInQuerySync(hit.path, basename(resource))) {
                    continue;
                }
                if (
                    !found.filtered &&
                    'filePattern' in query &&
                    query.filePattern &&
                    !isFilePatternMatch(
                        { relativePath: hit.path, searchPath: hit.path },
                        query.filePattern,
                        !query.shouldGlobMatchFilePattern,
                        query.ignoreGlobCase
                    )
                ) {
                    continue;
                }
                if (('exists' in query && query.exists) || count >= (query.maxResults ?? Infinity)) {
                    limitHit = true;
                    break;
                }
                count++;
                const file: IFileMatch = matches.get(hit.path) ?? { resource };
                if (
                    'contentPattern' in query &&
                    hit.text !== undefined &&
                    hit.line !== undefined &&
                    hit.start !== undefined &&
                    hit.end !== undefined
                ) {
                    (file.results ??= []).push(
                        new TextSearchMatch(
                            hit.text,
                            new OneLineRange(hit.line, hit.start, hit.end),
                            query.previewOptions
                        )
                    );
                }
                matches.set(hit.path, file);
            }
            for (const file of matches.values()) {
                results.push(file);
                progress?.(file);
            }
        }
        return { results, limitHit, messages: [] };
    }
}

export class LocalFileSearchWorkerClient extends Disposable implements ISearchResultProvider {
    protected _worker: IWebWorkerClient<ILocalFileSearchWorker> | null;

    private readonly _onDidReceiveTextSearchMatch = this._register(
        new Emitter<{ match: IFileMatch<UriComponents>; queryId: number }>()
    );
    readonly onDidReceiveTextSearchMatch: Event<{ match: IFileMatch<UriComponents>; queryId: number }> =
        this._onDidReceiveTextSearchMatch.event;

    private cache: { key: string; cache: ISearchComplete } | undefined;

    private queryId: number = 0;

    constructor(
        @IFileService private fileService: IFileService,
        @IUriIdentityService private uriIdentityService: IUriIdentityService,
        @IWebWorkerService private webWorkerService: IWebWorkerService
    ) {
        super();
        this._worker = null;
    }

    getAIName(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    sendTextSearchMatch(match: IFileMatch<UriComponents>, queryId: number): void {
        this._onDidReceiveTextSearchMatch.fire({ match, queryId });
    }

    @memoize
    private get fileSystemProvider(): HTMLFileSystemProvider {
        return this.fileService.getProvider(Schemas.file) as HTMLFileSystemProvider;
    }

    private cancelQuery(queryId: number) {
        const proxy = this._getOrCreateWorker().proxy;
        proxy.$cancelQuery(queryId)?.catch(onUnexpectedError);
    }

    async textSearch(
        query: ITextQuery,
        onProgress?: (p: ISearchProgressItem) => void,
        token?: CancellationToken
    ): Promise<ISearchComplete> {
        try {
            const queryDisposables = new DisposableStore();

            const proxy = this._getOrCreateWorker().proxy;
            const results: IFileMatch[] = [];

            let limitHit = false;

            await Promise.all(
                query.folderQueries.map(async (fq) => {
                    const queryId = this.queryId++;
                    queryDisposables.add(
                        token?.onCancellationRequested((_e) => this.cancelQuery(queryId)) || Disposable.None
                    );

                    const handle: FileSystemHandle | undefined = await this.fileSystemProvider.getHandle(fq.folder);
                    if (!handle || !WebFileSystemAccess.isFileSystemDirectoryHandle(handle)) {
                        console.error('Could not get directory handle for ', fq);
                        return;
                    }

                    // force resource to revive using URI.revive.
                    // TODO @andrea see why we can't just use `revive()` below. For some reason, (<MarshalledObject>obj).$mid was undefined for result.resource
                    const reviveMatch = (result: IFileMatch<UriComponents>): IFileMatch => ({
                        resource: URI.revive(result.resource),
                        results: revive(result.results)
                    });

                    queryDisposables.add(
                        this.onDidReceiveTextSearchMatch((e) => {
                            if (e.queryId === queryId) {
                                onProgress?.(reviveMatch(e.match));
                            }
                        })
                    );

                    const ignorePathCasing = this.uriIdentityService.extUri.ignorePathCasing(fq.folder);
                    const folderResults = await proxy.$searchDirectory(handle, query, fq, ignorePathCasing, queryId);
                    for (const folderResult of folderResults.results) {
                        results.push(revive(folderResult));
                    }

                    if (folderResults.limitHit) {
                        limitHit = true;
                    }
                })
            );

            queryDisposables.dispose();
            const result = { messages: [], results, limitHit };
            return result;
        } catch (e) {
            console.error('Error performing web worker text search', e);
            return {
                results: [],
                messages: [
                    {
                        text: localize('errorSearchText', 'Unable to search with Web Worker text searcher'),
                        type: TextSearchCompleteMessageType.Warning
                    }
                ]
            };
        }
    }

    async fileSearch(query: IFileQuery, token?: CancellationToken): Promise<ISearchComplete> {
        try {
            const queryDisposables = new DisposableStore();
            let limitHit = false;

            const proxy = this._getOrCreateWorker().proxy;
            const results: IFileMatch[] = [];
            await Promise.all(
                query.folderQueries.map(async (fq) => {
                    const queryId = this.queryId++;
                    queryDisposables.add(
                        token?.onCancellationRequested((_e) => this.cancelQuery(queryId)) || Disposable.None
                    );

                    const handle: FileSystemHandle | undefined = await this.fileSystemProvider.getHandle(fq.folder);
                    if (!handle || !WebFileSystemAccess.isFileSystemDirectoryHandle(handle)) {
                        console.error('Could not get directory handle for ', fq);
                        return;
                    }
                    const caseSensitive = this.uriIdentityService.extUri.ignorePathCasing(fq.folder);
                    const folderResults = await proxy.$listDirectory(handle, query, fq, caseSensitive, queryId);
                    for (const folderResult of folderResults.results) {
                        results.push({ resource: URI.joinPath(fq.folder, folderResult) });
                    }
                    if (folderResults.limitHit) {
                        limitHit = true;
                    }
                })
            );

            queryDisposables.dispose();

            const result = { messages: [], results, limitHit };
            return result;
        } catch (e) {
            console.error('Error performing web worker file search', e);
            return {
                results: [],
                messages: [
                    {
                        text: localize('errorSearchFile', 'Unable to search with Web Worker file searcher'),
                        type: TextSearchCompleteMessageType.Warning
                    }
                ]
            };
        }
    }

    clearCache(cacheKey: string): Promise<void> {
        if (this.cache?.key === cacheKey) {
            this.cache = undefined;
        }
        return Promise.resolve();
    }

    private _getOrCreateWorker(): IWebWorkerClient<ILocalFileSearchWorker> {
        if (!this._worker) {
            try {
                this._worker = this._register(
                    this.webWorkerService.createWorkerClient<ILocalFileSearchWorker>(
                        new WebWorkerDescriptor({
                            esmModuleLocation: FileAccess.asBrowserUri(
                                'vs/workbench/services/search/worker/localFileSearchMain.js'
                            ),
                            label: 'LocalFileSearchWorker'
                        })
                    )
                );
                LocalFileSearchWorkerHost.setChannel(this._worker, {
                    $sendTextSearchMatch: (match, queryId) => {
                        return this.sendTextSearchMatch(match, queryId);
                    }
                });
            } catch (err) {
                logOnceWebWorkerWarning(err);
                throw err;
            }
        }
        return this._worker;
    }
}

registerSingleton(ISearchService, RemoteSearchService, InstantiationType.Delayed);
