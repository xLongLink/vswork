/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ILanguagePackService } from '@vswork/platform/languagePacks/common/languagePacks.js';
import { NativeLanguagePackService } from '@vswork/platform/languagePacks/node/languagePacks.js';

export class LocalizationsUpdater extends Disposable {
    constructor(
        @ILanguagePackService
        private readonly localizationsService: NativeLanguagePackService
    ) {
        super();

        this.updateLocalizations();
    }

    private updateLocalizations(): void {
        this.localizationsService.update()?.catch(onUnexpectedError);
    }
}
