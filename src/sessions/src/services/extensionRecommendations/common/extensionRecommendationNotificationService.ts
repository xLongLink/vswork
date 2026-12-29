/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
    IExtensionRecommendationNotificationService,
    RecommendationsNotificationResult
} from '@vswork/platform/extensionRecommendations/common/extensionRecommendations.js';

export class NullExtensionRecommendationNotificationService implements IExtensionRecommendationNotificationService {
    readonly _serviceBrand: undefined;

    readonly ignoredRecommendations: string[] = [];

    hasToIgnoreRecommendationNotifications(): boolean {
        return true;
    }

    promptImportantExtensionsInstallNotification(): Promise<RecommendationsNotificationResult> {
        return Promise.resolve(RecommendationsNotificationResult.Ignored);
    }

    async promptWorkspaceRecommendations(): Promise<void> {
        // no-op
    }
}
