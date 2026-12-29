/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAction } from '@vswork/core/common/actions.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IStringDictionary } from '@vswork/core/common/collections.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';

import {
    IChatMessage,
    ILanguageModelChatMetadata,
    ILanguageModelChatMetadataAndIdentifier,
    ILanguageModelChatProvider,
    ILanguageModelChatRequestOptions,
    ILanguageModelChatResponse,
    ILanguageModelChatSelector,
    ILanguageModelProviderDescriptor,
    ILanguageModelsGroup,
    ILanguageModelsService,
    IModelsControlManifest,
    IUserFriendlyLanguageModel
} from '../../../../src/contrib/chat/common/languageModels.js';
import { ILanguageModelsProviderGroup } from '../../../../src/contrib/chat/common/languageModelsConfiguration.js';

export class NullLanguageModelsService implements ILanguageModelsService {
    _serviceBrand: undefined;

    registerLanguageModelProvider(_vendor: string, _provider: ILanguageModelChatProvider): IDisposable {
        return Disposable.None;
    }

    deltaLanguageModelChatProviderDescriptors(
        _added: IUserFriendlyLanguageModel[],
        _removed: IUserFriendlyLanguageModel[]
    ): void {}

    onDidChangeLanguageModels: ILanguageModelsService['onDidChangeLanguageModels'] = Event.None;
    onDidChangeLanguageModelVendors = Event.None;
    onDidChangeModelsControlManifest = Event.None;
    onDidChangePinnedModels = Event.None;
    onDidChangeModelVisibility = Event.None;

    getVendors(): ILanguageModelProviderDescriptor[] {
        return [];
    }

    getVendor(_vendor: string): ILanguageModelProviderDescriptor | undefined {
        return undefined;
    }

    getLanguageModelIds(): string[] {
        return [];
    }

    lookupLanguageModel(_identifier: string): ILanguageModelChatMetadata | undefined {
        return undefined;
    }

    lookupLanguageModelByQualifiedName(_qualifiedName: string) {
        return undefined;
    }

    getLanguageModels(): ILanguageModelChatMetadataAndIdentifier[] {
        return [];
    }

    setContributedSessionModels(): void {}

    clearContributedSessionModels(): void {}

    getLanguageModelGroups(_vendor: string): ILanguageModelsGroup[] {
        return [];
    }

    hasResolvedVendor(_vendor: string): boolean {
        return false;
    }

    selectLanguageModels(_selector: ILanguageModelChatSelector): Promise<string[]> {
        return Promise.resolve([]);
    }

    sendChatRequest(
        _identifier: string,
        _from: ExtensionIdentifier | undefined,
        _messages: IChatMessage[],
        _options: ILanguageModelChatRequestOptions,
        _token: CancellationToken
    ): Promise<ILanguageModelChatResponse> {
        throw new Error('Method not implemented.');
    }

    computeTokenLength(
        _identifier: string,
        _message: string | IChatMessage,
        _token: CancellationToken
    ): Promise<number> {
        throw new Error('Method not implemented.');
    }

    getModelConfiguration(_modelId: string): IStringDictionary<unknown> | undefined {
        return undefined;
    }

    async setModelConfiguration(_modelId: string, _values: IStringDictionary<unknown>): Promise<void> {}

    getModelConfigurationActions(_modelId: string): IAction[] {
        return [];
    }

    async configureLanguageModelsProviderGroup(_vendorId: string, _name?: string): Promise<void> {}

    async renameLanguageModelsProviderGroup(_vendorId: string, _providerGroupName: string): Promise<void> {}

    async updateLanguageModelsProviderGroupApiKey(_vendorId: string, _providerGroupName: string): Promise<void> {}

    resolveLanguageModelsProviderGroupApiKey(
        _vendorId: string,
        _providerGroupName: string
    ): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }

    async addLanguageModelsProviderGroupModel(_vendorId: string, _providerGroupName: string): Promise<void> {}

    async openLanguageModelsProviderGroupSettings(_vendorId: string, _providerGroupName: string): Promise<void> {}

    async configureModel(_modelId: string): Promise<void> {}

    async addLanguageModelsProviderGroup(
        _name: string,
        _vendorId: string,
        _configuration: IStringDictionary<unknown> | undefined
    ): Promise<void> {}

    async removeLanguageModelsProviderGroup(_vendorId: string, _providerGroupName: string): Promise<void> {}

    async migrateLanguageModelsProviderGroup(
        _languageModelsProviderGroup: ILanguageModelsProviderGroup
    ): Promise<void> {}

    getPinnedModelIds(): string[] {
        return [];
    }
    pinModel(_modelIdentifier: string): void {}
    unpinModel(_modelIdentifier: string): void {}
    isModelPinned(_modelIdentifier: string): boolean {
        return false;
    }

    isModelHidden(_modelIdentifier: string): boolean {
        return false;
    }
    isGroupHidden(_vendor: string, _groupName: string): boolean {
        return false;
    }
    setModelHidden(_modelIdentifier: string, _hidden: boolean): void {}
    setModelsHidden(_modelIdentifiers: readonly string[], _hidden: boolean): void {}
    setGroupHidden(_vendor: string, _groupName: string, _hidden: boolean): void {}
    getHiddenModelIds(): string[] {
        return [];
    }

    getModelsControlManifest(): IModelsControlManifest {
        return { free: {}, paid: {} };
    }

    restrictedChatParticipants = observableValue('restrictedChatParticipants', Object.create(null));
}
