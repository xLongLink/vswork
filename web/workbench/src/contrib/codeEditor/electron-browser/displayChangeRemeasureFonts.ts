/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ThrottledDelayer } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { FontMeasurements } from '@vswork/editor/browser/config/fontMeasurements.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';

class DisplayChangeRemeasureFonts extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.displayChangeRemeasureFonts';

    private readonly _delayer = this._register(new ThrottledDelayer(2000));

    constructor(@INativeHostService nativeHostService: INativeHostService) {
        super();

        this._register(
            nativeHostService.onDidChangeDisplay(() => {
                this._delayer
                    .trigger(() => {
                        FontMeasurements.clearAllFontInfos();
                        return Promise.resolve();
                    })
                    ?.catch(onUnexpectedError);
            })
        );
    }
}

registerWorkbenchContribution2(DisplayChangeRemeasureFonts.ID, DisplayChangeRemeasureFonts, WorkbenchPhase.Eventually);
