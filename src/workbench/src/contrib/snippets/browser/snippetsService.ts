/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { insertInto } from '@vswork/core/common/arrays.js';
import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { combinedDisposable, DisposableStore, IDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { FileAccess } from '@vswork/core/common/network.js';
import * as resources from '@vswork/core/common/resources.js';
import { isStringArray } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { Position } from '@vswork/editor/common/core/position.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ILanguageConfigurationService } from '@vswork/editor/common/languages/languageConfigurationRegistry.js';
import { setSnippetSuggestSupport } from '@vswork/editor/contrib/suggest/browser/suggest.js';
import { IExtensionResourceLoaderService } from '@vswork/platform/extensionResourceLoader/common/extensionResourceLoader.js';
import { FileChangeType, IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IWorkspace, IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ILifecycleService, LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { IUserDataProfileService } from '../../../services/userDataProfile/common/userDataProfile.js';
import { SnippetCompletionProvider } from './snippetCompletionProvider.js';
import { ISnippetGetOptions, ISnippetsService } from './snippets.js';
import { Snippet, SnippetFile, SnippetSource } from './snippetsFile.js';

const builtinSnippets = [
    {
        file: 'batchfile.code-snippets',
        languages: ['bat'],
        label: localize('snippets.batchfile.code-snippets', 'Windows Bat Language Basics')
    },
    {
        file: 'coffeescript.code-snippets',
        languages: ['coffeescript'],
        label: localize('snippets.coffeescript.code-snippets', 'CoffeeScript Language Basics')
    },
    { file: 'c.code-snippets', languages: ['c'], label: localize('snippets.c.code-snippets', 'C/C++ Language Basics') },
    {
        file: 'cpp.code-snippets',
        languages: ['cpp'],
        label: localize('snippets.cpp.code-snippets', 'C/C++ Language Basics')
    },
    {
        file: 'csharp.code-snippets',
        languages: ['csharp'],
        label: localize('snippets.csharp.code-snippets', 'C# Language Basics')
    },
    {
        file: 'fsharp.code-snippets',
        languages: ['fsharp'],
        label: localize('snippets.fsharp.code-snippets', 'F# Language Basics')
    },
    {
        file: 'groovy.code-snippets',
        languages: ['groovy'],
        label: localize('snippets.groovy.code-snippets', 'Groovy Language Basics')
    },
    {
        file: 'html.code-snippets',
        languages: ['html'],
        label: localize('snippets.html.code-snippets', 'HTML Language Basics')
    },
    {
        file: 'java.code-snippets',
        languages: ['java'],
        label: localize('snippets.java.code-snippets', 'Java Language Basics')
    },
    {
        file: 'javascript.code-snippets',
        languages: ['javascript', 'javascriptreact'],
        label: localize('snippets.javascript.code-snippets', 'JavaScript Language Basics')
    },
    {
        file: 'markdown.code-snippets',
        languages: ['markdown'],
        label: localize('snippets.markdown.code-snippets', 'Markdown Language Basics')
    },
    {
        file: 'php.code-snippets',
        languages: ['php'],
        label: localize('snippets.php.code-snippets', 'PHP Language Basics')
    },
    {
        file: 'swift.code-snippets',
        languages: ['swift'],
        label: localize('snippets.swift.code-snippets', 'Swift Language Basics')
    },
    {
        file: 'typescript.code-snippets',
        languages: ['typescript', 'typescriptreact'],
        label: localize('snippets.typescript.code-snippets', 'TypeScript Language Basics')
    },
    {
        file: 'vb.code-snippets',
        languages: ['vb'],
        label: localize('snippets.vb.code-snippets', 'Visual Basic Language Basics')
    }
];

function watch(service: IFileService, resource: URI, callback: () => unknown): IDisposable {
    return combinedDisposable(
        service.watch(resource),
        service.onDidFilesChange((e) => {
            if (e.affects(resource)) {
                callback();
            }
        })
    );
}

class SnippetEnablement {
    private static _key = 'snippets.ignoredSnippets';

    private readonly _ignored: Set<string>;

    constructor(@IStorageService private readonly _storageService: IStorageService) {
        const raw = _storageService.get(SnippetEnablement._key, StorageScope.PROFILE, '');
        let data: unknown;
        try {
            data = JSON.parse(raw);
        } catch {
            data = undefined;
        }

        this._ignored = isStringArray(data) ? new Set(data) : new Set();
    }

    isIgnored(id: string): boolean {
        return this._ignored.has(id);
    }

    updateIgnored(id: string, value: boolean): void {
        let changed = false;
        if (this._ignored.has(id) && !value) {
            this._ignored.delete(id);
            changed = true;
        } else if (!this._ignored.has(id) && value) {
            this._ignored.add(id);
            changed = true;
        }
        if (changed) {
            this._storageService.store(
                SnippetEnablement._key,
                JSON.stringify(Array.from(this._ignored)),
                StorageScope.PROFILE,
                StorageTarget.USER
            );
        }
    }
}

class SnippetUsageTimestamps {
    private static _key = 'snippets.usageTimestamps';

    private readonly _usages: Map<string, number>;

    constructor(@IStorageService private readonly _storageService: IStorageService) {
        const raw = _storageService.get(SnippetUsageTimestamps._key, StorageScope.PROFILE, '');
        let data: [string, number][] | undefined;
        try {
            data = JSON.parse(raw) as [string, number][];
        } catch {
            data = [];
        }

        this._usages = Array.isArray(data) ? new Map(data) : new Map<string, number>();
    }

    getUsageTimestamp(id: string): number | undefined {
        return this._usages.get(id);
    }

    updateUsageTimestamp(id: string): void {
        // map uses insertion order, we want most recent at the end
        this._usages.delete(id);
        this._usages.set(id, Date.now());

        // persist last 100 item
        const all = [...this._usages].slice(-100);
        this._storageService.store(
            SnippetUsageTimestamps._key,
            JSON.stringify(all),
            StorageScope.PROFILE,
            StorageTarget.USER
        );
    }
}

export class SnippetsService implements ISnippetsService {
    declare readonly _serviceBrand: undefined;

    private readonly _disposables = new DisposableStore();
    private readonly _pendingWork = new Set<Promise<void>>();
    private readonly _files = new ResourceMap<SnippetFile>();
    private readonly _enablement: SnippetEnablement;
    private readonly _usageTimestamps: SnippetUsageTimestamps;

    constructor(
        @IUserDataProfileService
        private readonly _userDataProfileService: IUserDataProfileService,
        @IWorkspaceContextService
        private readonly _contextService: IWorkspaceContextService,
        @ILanguageService private readonly _languageService: ILanguageService,
        @ILogService private readonly _logService: ILogService,
        @IFileService private readonly _fileService: IFileService,
        @ITextFileService private readonly _textfileService: ITextFileService,
        @IExtensionResourceLoaderService
        private readonly _extensionResourceLoaderService: IExtensionResourceLoaderService,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ILanguageConfigurationService
        languageConfigurationService: ILanguageConfigurationService
    ) {
        this._trackPendingWork(
            Promise.resolve(
                lifecycleService.when(LifecyclePhase.Restored).then(() => {
                    this._initBuiltinSnippets();
                    this._initUserSnippets()?.catch(onUnexpectedError);
                    this._initWorkspaceSnippets();
                })
            )
        );

        setSnippetSuggestSupport(
            new SnippetCompletionProvider(this._languageService, this, languageConfigurationService)
        );

        this._enablement = instantiationService.createInstance(SnippetEnablement);
        this._usageTimestamps = instantiationService.createInstance(SnippetUsageTimestamps);
    }

    dispose(): void {
        this._disposables.dispose();
    }

    isEnabled(snippet: Snippet): boolean {
        return !this._enablement.isIgnored(snippet.snippetIdentifier);
    }

    updateEnablement(snippet: Snippet, enabled: boolean): void {
        this._enablement.updateIgnored(snippet.snippetIdentifier, !enabled);
    }

    updateUsageTimestamp(snippet: Snippet): void {
        this._usageTimestamps.updateUsageTimestamp(snippet.snippetIdentifier);
    }

    private async _joinSnippets(): Promise<void> {
        const promises = [...this._pendingWork];
        await Promise.all(promises);
    }

    private _trackPendingWork(work: Promise<void>): void {
        this._pendingWork.add(work);
        work.then(
            () => this._pendingWork.delete(work),
            (error) => {
                this._pendingWork.delete(work);
                this._logService.error(toError(error));
            }
        );
    }

    async getSnippetFiles(): Promise<Iterable<SnippetFile>> {
        await this._joinSnippets();
        return this._files.values();
    }

    async getSnippets(
        languageId: string | undefined,
        resourceUri?: URI,
        opts?: ISnippetGetOptions
    ): Promise<Snippet[]> {
        await this._joinSnippets();

        const result: Snippet[] = [];
        const promises: Promise<unknown>[] = [];

        if (languageId) {
            if (this._languageService.isRegisteredLanguageId(languageId)) {
                for (const file of this._files.values()) {
                    promises.push(
                        file
                            .load()
                            .then((file) => file.select(languageId, result))
                            .catch((err) => this._logService.error(toError(err), file.location.toString()))
                    );
                }
            }
        } else {
            for (const file of this._files.values()) {
                promises.push(
                    file
                        .load()
                        .then((file) => insertInto(result, result.length, file.data))
                        .catch((err) => this._logService.error(toError(err), file.location.toString()))
                );
            }
        }
        await Promise.all(promises);
        return this._filterAndSortSnippets(result, resourceUri, opts);
    }

    getSnippetsSync(languageId: string, resourceUri?: URI, opts?: ISnippetGetOptions): Snippet[] {
        const result: Snippet[] = [];
        if (this._languageService.isRegisteredLanguageId(languageId)) {
            for (const file of this._files.values()) {
                // kick off loading (which is a noop in case it's already loaded)
                // and optimistically collect snippets
                file.load().catch((_err) => {
                    /*ignore*/
                });
                file.select(languageId, result);
            }
        }
        return this._filterAndSortSnippets(result, resourceUri, opts);
    }

    private _filterAndSortSnippets(snippets: Snippet[], resourceUri?: URI, opts?: ISnippetGetOptions): Snippet[] {
        const result: Snippet[] = [];

        for (const snippet of snippets) {
            if (!snippet.prefix && !opts?.includeNoPrefixSnippets) {
                // prefix or no-prefix wanted
                continue;
            }
            if (!this.isEnabled(snippet) && !opts?.includeDisabledSnippets) {
                // enabled or disabled wanted
                continue;
            }
            if (
                typeof opts?.fileTemplateSnippets === 'boolean' &&
                opts.fileTemplateSnippets !== snippet.isFileTemplate
            ) {
                // isTopLevel requested but mismatching
                continue;
            }
            if (resourceUri && !snippet.isFileIncluded(resourceUri)) {
                // include/exclude settings don't match
                continue;
            }
            result.push(snippet);
        }

        return result.sort((a, b) => {
            let result = 0;
            if (!opts?.noRecencySort) {
                const val1 = this._usageTimestamps.getUsageTimestamp(a.snippetIdentifier) ?? -1;
                const val2 = this._usageTimestamps.getUsageTimestamp(b.snippetIdentifier) ?? -1;
                result = val2 - val1;
            }
            if (result === 0) {
                result = this._compareSnippet(a, b);
            }
            return result;
        });
    }

    private _compareSnippet(a: Snippet, b: Snippet): number {
        if (a.snippetSource < b.snippetSource) {
            return -1;
        } else if (a.snippetSource > b.snippetSource) {
            return 1;
        } else if (a.source < b.source) {
            return -1;
        } else if (a.source > b.source) {
            return 1;
        } else if (a.name > b.name) {
            return 1;
        } else if (a.name < b.name) {
            return -1;
        } else {
            return 0;
        }
    }

    // --- loading, watching

    private _initBuiltinSnippets(): void {
        for (const { file, languages, label } of builtinSnippets) {
            const location = FileAccess.asFileUri(`vs/workbench/contrib/snippets/browser/media/${file}`);
            this._files.set(
                location,
                new SnippetFile(
                    SnippetSource.Builtin,
                    location,
                    languages,
                    label,
                    this._fileService,
                    this._extensionResourceLoaderService
                )
            );
        }
    }

    private _initWorkspaceSnippets(): void {
        // workspace stuff
        const disposables = new DisposableStore();
        const updateWorkspaceSnippets = () => {
            disposables.clear();
            this._trackPendingWork(this._initWorkspaceFolderSnippets(this._contextService.getWorkspace(), disposables));
        };
        this._disposables.add(disposables);
        this._disposables.add(this._contextService.onDidChangeWorkspaceFolders(updateWorkspaceSnippets));
        this._disposables.add(this._contextService.onDidChangeWorkbenchState(updateWorkspaceSnippets));
        updateWorkspaceSnippets();
    }

    private async _initWorkspaceFolderSnippets(workspace: IWorkspace, bucket: DisposableStore): Promise<void> {
        const promises = workspace.folders.map(async (folder) => {
            const snippetFolder = folder.toResource('.vscode');
            const value = await this._fileService.exists(snippetFolder);
            if (value) {
                this._initFolderSnippets(SnippetSource.Workspace, snippetFolder, bucket)?.catch(onUnexpectedError);
            } else {
                // watch
                bucket.add(
                    this._fileService.onDidFilesChange((e) => {
                        if (e.contains(snippetFolder, FileChangeType.ADDED)) {
                            this._initFolderSnippets(SnippetSource.Workspace, snippetFolder, bucket)?.catch(
                                onUnexpectedError
                            );
                        }
                    })
                );
            }
        });
        await Promise.all(promises);
    }

    private async _initUserSnippets(): Promise<void> {
        const disposables = new DisposableStore();
        const updateUserSnippets = async () => {
            disposables.clear();
            const userSnippetsFolder = this._userDataProfileService.currentProfile.snippetsHome;
            await this._fileService.createFolder(userSnippetsFolder);
            await this._initFolderSnippets(SnippetSource.User, userSnippetsFolder, disposables);
        };
        this._disposables.add(disposables);
        this._disposables.add(
            this._userDataProfileService.onDidChangeCurrentProfile((e) =>
                e.join(asPromise(() => this._trackPendingWork(updateUserSnippets())))
            )
        );
        await updateUserSnippets();
    }

    private _initFolderSnippets(source: SnippetSource, folder: URI, bucket: DisposableStore): Promise<void> {
        const disposables = new DisposableStore();
        const addFolderSnippets = async () => {
            disposables.clear();
            if (!(await this._fileService.exists(folder))) {
                return;
            }
            try {
                const stat = await this._fileService.resolve(folder);
                for (const entry of stat.children || []) {
                    disposables.add(this._addSnippetFile(entry.resource, source));
                }
            } catch (err) {
                this._logService.error(`Failed snippets from folder '${folder.toString()}'`, err);
            }
        };

        bucket.add(
            this._textfileService.files.onDidSave((e) => {
                if (resources.isEqualOrParent(e.model.resource, folder)) {
                    addFolderSnippets()?.catch(onUnexpectedError);
                }
            })
        );
        bucket.add(watch(this._fileService, folder, addFolderSnippets));
        bucket.add(disposables);
        return addFolderSnippets();
    }

    private _addSnippetFile(uri: URI, source: SnippetSource): IDisposable {
        const ext = resources.extname(uri);
        if (source === SnippetSource.User && ext === '.json') {
            const langName = resources.basename(uri).replace(/\.json/, '');
            this._files.set(
                uri,
                new SnippetFile(
                    source,
                    uri,
                    [langName],
                    undefined,
                    this._fileService,
                    this._extensionResourceLoaderService
                )
            );
        } else if (ext === '.code-snippets') {
            this._files.set(
                uri,
                new SnippetFile(
                    source,
                    uri,
                    undefined,
                    undefined,
                    this._fileService,
                    this._extensionResourceLoaderService
                )
            );
        }
        return { dispose: () => this._files.delete(uri) };
    }
}

export interface ISimpleModel {
    getLineContent(lineNumber: number): string;
}

export function getNonWhitespacePrefix(model: ISimpleModel, position: Position): string {
    /**
     * Do not analyze more characters
     */
    const MAX_PREFIX_LENGTH = 100;

    const line = model.getLineContent(position.lineNumber).substr(0, position.column - 1);

    const minChIndex = Math.max(0, line.length - MAX_PREFIX_LENGTH);
    for (let chIndex = line.length - 1; chIndex >= minChIndex; chIndex--) {
        const ch = line.charAt(chIndex);

        if (/\s/.test(ch)) {
            return line.substr(chIndex + 1);
        }
    }

    if (minChIndex === 0) {
        return line;
    }

    return '';
}
