/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';

class SleepResumeRepaintMinimap extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.sleepResumeRepaintMinimap';

    constructor(
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @INativeHostService nativeHostService: INativeHostService
    ) {
        super();

        this._register(
            nativeHostService.onDidResumeOS(() => {
                codeEditorService.listCodeEditors().forEach((editor) => editor.render(true));
            })
        );
    }
}

registerWorkbenchContribution2(SleepResumeRepaintMinimap.ID, SleepResumeRepaintMinimap, WorkbenchPhase.Eventually);
