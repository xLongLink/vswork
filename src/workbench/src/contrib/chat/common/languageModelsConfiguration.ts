/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStringDictionary } from '@vswork/core/common/collections.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import { IRange } from '@vswork/editor/common/core/range.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';

export const ILanguageModelsConfigurationService = createDecorator<ILanguageModelsConfigurationService>(
    'ILanguageModelsConfigurationService'
);

export interface ConfigureLanguageModelsOptions {
    group: ILanguageModelsProviderGroup;
    snippet?: string;
    snippetTarget?: 'group' | 'models';
}

export interface ILanguageModelsConfigurationService {
    readonly _serviceBrand: undefined;

    readonly configurationFile: URI;

    readonly onDidChangeLanguageModelGroups: Event<readonly ILanguageModelsProviderGroup[]>;

    /** Resolves after the first config-file load attempt (success or failure), so callers can distinguish empty from not-yet-loaded. Never rejects. */
    readonly whenReady: Promise<void>;

    getLanguageModelsProviderGroups(): readonly ILanguageModelsProviderGroup[];

    addLanguageModelsProviderGroup(
        languageModelsProviderGroup: ILanguageModelsProviderGroup
    ): Promise<ILanguageModelsProviderGroup>;

    updateLanguageModelsProviderGroup(
        from: ILanguageModelsProviderGroup,
        to: ILanguageModelsProviderGroup
    ): Promise<ILanguageModelsProviderGroup>;

    removeLanguageModelsProviderGroup(languageModelGroup: ILanguageModelsProviderGroup): Promise<void>;

    configureLanguageModels(options?: ConfigureLanguageModelsOptions): Promise<void>;
}

export interface ILanguageModelsProviderGroup extends IStringDictionary<unknown> {
    readonly name: string;
    readonly vendor: string;
    readonly range?: IRange;
    readonly modelsRange?: IRange;
    readonly settings?: IStringDictionary<IStringDictionary<unknown>>;
}
