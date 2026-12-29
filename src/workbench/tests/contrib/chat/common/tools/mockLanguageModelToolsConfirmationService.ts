/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';

import { ConfirmedReason } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import {
    ILanguageModelToolConfirmationActions,
    ILanguageModelToolConfirmationContribution,
    ILanguageModelToolConfirmationRef,
    ILanguageModelToolsConfirmationService
} from '../../../../../src/contrib/chat/common/tools/languageModelToolsConfirmationService.js';
import { IToolData } from '../../../../../src/contrib/chat/common/tools/languageModelToolsService.js';

export class MockLanguageModelToolsConfirmationService implements ILanguageModelToolsConfirmationService {
    manageConfirmationPreferences(
        _tools: readonly IToolData[],
        _options?: { defaultScope?: 'workspace' | 'profile' | 'session'; focusToolId?: string }
    ): void {
        throw new Error('Method not implemented.');
    }
    registerConfirmationContribution(
        _toolName: string,
        _contribution: ILanguageModelToolConfirmationContribution
    ): IDisposable {
        throw new Error('Method not implemented.');
    }
    toolCanManageConfirmation(): boolean {
        return false;
    }
    resetToolAutoConfirmation(): void {}
    getPreConfirmAction(_ref: ILanguageModelToolConfirmationRef): ConfirmedReason | undefined {
        return undefined;
    }
    getPostConfirmAction(_ref: ILanguageModelToolConfirmationRef): ConfirmedReason | undefined {
        return undefined;
    }
    getPreConfirmActions(_ref: ILanguageModelToolConfirmationRef): ILanguageModelToolConfirmationActions[] {
        return [];
    }
    getPostConfirmActions(_ref: ILanguageModelToolConfirmationRef): ILanguageModelToolConfirmationActions[] {
        return [];
    }
    declare readonly _serviceBrand: undefined;
}
