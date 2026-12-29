/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IStringDictionary } from '@vswork/core/common/collections.js';
import { Event } from '@vswork/core/common/event.js';
import { URI } from '@vswork/core/common/uri.js';
import {
    IExtensionRecommendationReason,
    IExtensionRecommendationsService
} from '@vswork/workbench/services/extensionRecommendations/common/extensionRecommendations.js';

/**
 * The Agents window doesn't recommend extensions, but shows extension pages, which show why extensions are recommended.
 */
export class NullExtensionRecommendationsService implements IExtensionRecommendationsService {
    readonly _serviceBrand: undefined;

    readonly onDidChangeRecommendations = Event.None;

    getAllRecommendationsWithReason(): IStringDictionary<IExtensionRecommendationReason> {
        return {};
    }

    getImportantRecommendations(): Promise<string[]> {
        return Promise.resolve([]);
    }

    getOtherRecommendations(): Promise<string[]> {
        return Promise.resolve([]);
    }

    getFileBasedRecommendations(): string[] {
        return [];
    }

    getExeBasedRecommendations(): Promise<{ important: string[]; others: string[] }> {
        return Promise.resolve({ important: [], others: [] });
    }

    getConfigBasedRecommendations(): Promise<{ important: string[]; others: string[] }> {
        return Promise.resolve({ important: [], others: [] });
    }

    getWorkspaceRecommendations(): Promise<Array<string | URI>> {
        return Promise.resolve([]);
    }

    getKeymapRecommendations(): string[] {
        return [];
    }

    getLanguageRecommendations(): string[] {
        return [];
    }

    getRemoteRecommendations(): string[] {
        return [];
    }
}
