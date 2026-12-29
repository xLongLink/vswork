/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { ResourceSet } from '@vswork/core/common/map.js';
import { URI } from '@vswork/core/common/uri.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';

import { ParsedPromptFile } from '../../../../../../src/contrib/chat/common/promptSyntax/promptFileParser.js';
import { PromptsType } from '../../../../../../src/contrib/chat/common/promptSyntax/promptTypes.js';
import {
    IAgentInstructionFile,
    IAgentSkill,
    ICustomAgent,
    IInstructionFile,
    IPromptDiscoveryInfo,
    IPromptFileContext,
    IPromptFileResource,
    IPromptPath,
    IPromptsService,
    PromptsStorage
} from '../../../../../../src/contrib/chat/common/promptSyntax/service/promptsService.js';

export class MockPromptsService implements IPromptsService {
    _serviceBrand: undefined;

    private readonly _onDidChangeCustomAgents = new Emitter<void>();
    readonly onDidChangeCustomAgents = this._onDidChangeCustomAgents.event;

    private _customModes: ICustomAgent[] = [];

    setCustomModes(modes: ICustomAgent[]): void {
        this._customModes = modes;
        this._onDidChangeCustomAgents.fire();
    }

    getCustomAgents(_token: CancellationToken): Promise<readonly ICustomAgent[]> {
        return asPromise(() => {
            return this._customModes;
        });
    }

    // Stub implementations for required interface methods
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getSyntaxParserFor(_model: any): any {
        throw new Error('Not implemented');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    listPromptFiles(_type: any): Promise<readonly any[]> {
        throw new Error('Not implemented');
    }
    listPromptFilesForStorage(
        _type: PromptsType,
        _storage: PromptsStorage,
        _token: CancellationToken,
        _root?: URI
    ): Promise<readonly IPromptPath[]> {
        throw new Error('Not implemented');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getSourceFolders(_type: any): Promise<readonly any[]> {
        throw new Error('Not implemented');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getResolvedSourceFolders(_type: any): Promise<readonly any[]> {
        throw new Error('Not implemented');
    }
    isValidSlashCommandName(_command: string): boolean {
        return false;
    }
    hasPromptSlashCommand(_name: string): boolean {
        return false;
    }
    resolvePromptSlashCommand(
        _command: string,
        _sessionType: string | undefined,
        _token: CancellationToken
    ): Promise<never> {
        throw new Error('Not implemented');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getPromptSlashCommands(_token: CancellationToken): Promise<any[]> {
        throw new Error('Not implemented');
    }
    getPromptSlashCommandName(_uri: URI, _token: CancellationToken): Promise<string> {
        throw new Error('Not implemented');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    parse(_uri: URI, _type: any, _token: CancellationToken): Promise<any> {
        throw new Error('Not implemented');
    }
    parseNew(uri: URI, _token: CancellationToken): Promise<ParsedPromptFile> {
        return Promise.resolve({ uri });
    }
    getParsedPromptFile(_textModel: ITextModel): ParsedPromptFile {
        throw new Error('Not implemented');
    }
    registerContributedFile(
        _type: PromptsType,
        _uri: URI,
        _extension: IExtensionDescription,
        _name: string | undefined,
        _description: string | undefined,
        _when?: string,
        _sessionTypes?: readonly string[]
    ): IDisposable {
        throw new Error('Not implemented');
    }
    getPromptLocationLabel(_promptPath: IPromptPath): string {
        throw new Error('Not implemented');
    }
    listNestedAgentMDs(_token: CancellationToken): Promise<IAgentInstructionFile[]> {
        throw new Error('Not implemented');
    }
    listAgentInstructions(_token: CancellationToken): Promise<IAgentInstructionFile[]> {
        throw new Error('Not implemented');
    }
    getAgentFileURIFromModeFile(_oldURI: URI): URI | undefined {
        throw new Error('Not implemented');
    }
    getDisabledPromptFiles(_type: PromptsType): ResourceSet {
        throw new Error('Method not implemented.');
    }
    setDisabledPromptFiles(_type: PromptsType, _uris: ResourceSet): void {
        throw new Error('Method not implemented.');
    }
    registerPromptFileProvider(
        _extension: IExtensionDescription,
        _type: PromptsType,
        _provider: {
            providePromptFiles: (
                context: IPromptFileContext,
                token: CancellationToken
            ) => Promise<IPromptFileResource[] | undefined>;
        }
    ): IDisposable {
        throw new Error('Method not implemented.');
    }
    findAgentSkills(_token: CancellationToken): Promise<IAgentSkill[] | undefined> {
        throw new Error('Method not implemented.');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    getHooks(_token: CancellationToken): Promise<any> {
        throw new Error('Method not implemented.');
    }
    getInstructionFiles(_token: CancellationToken): Promise<readonly IInstructionFile[]> {
        throw new Error('Method not implemented.');
    }
    getDiscoveryInfo(_type: PromptsType, _token: CancellationToken): Promise<IPromptDiscoveryInfo> {
        throw new Error('Method not implemented.');
    }
    getVoiceInstructions(_token: CancellationToken): Promise<undefined> {
        return Promise.resolve(undefined);
    }
    getDictationInstructions(_token: CancellationToken): Promise<undefined> {
        return Promise.resolve(undefined);
    }
    dispose(): void {}
    onDidChangeInstructions: Event<void> = Event.None;
    onDidChangeAgentInstructions: Event<void> = Event.None;
    onDidChangePromptFiles: Event<void> = Event.None;
    onDidChangeSkills: Event<void> = Event.None;
    onDidChangeHooks: Event<void> = Event.None;
    onDidChangeSlashCommands: Event<void> = Event.None;
}
