/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '@vswork/editor/common/services/resolverService.js';

import { chatInputSchemes } from '../../../../common/constants.js';

export class ChatInputBoxContentProvider extends Disposable implements ITextModelContentProvider {
    constructor(
        @ITextModelService textModelService: ITextModelService,
        @IModelService private readonly modelService: IModelService,
        @ILanguageService private readonly languageService: ILanguageService
    ) {
        super();
        // Every chat input scheme needs this: paste edits are applied through the
        // bulk edit service, which resolves the target model by URI.
        for (const scheme of chatInputSchemes) {
            this._register(textModelService.registerTextModelContentProvider(scheme, this));
        }
    }

    provideTextContent(resource: URI): Promise<ITextModel | null> {
        return asPromise(() => {
            const existing = this.modelService.getModel(resource);
            if (existing) {
                return existing;
            }
            return this.modelService.createModel('', this.languageService.createById('chatinput'), resource);
        });
    }
}
