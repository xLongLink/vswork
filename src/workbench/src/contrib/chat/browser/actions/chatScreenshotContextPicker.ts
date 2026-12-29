/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getWindow } from '@vswork/core/browser/dom.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { StopWatch } from '@vswork/core/common/stopwatch.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IHostService } from '../../../../services/host/browser/host.js';
import {
    getScreenshotToolImageData,
    IScreenshotToolService,
    ScreenshotToolEntryPoint,
    ScreenshotToolMode,
    ScreenshotToolOutcome
} from '../../../screenshotTool/browser/screenshotTool.js';
import { IChatRequestVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { IChatContextPickService } from '../attachments/chatContextPickService.js';
import { convertBufferToScreenshotVariable } from '../attachments/chatScreenshotContext.js';
import { IChatWidget } from '../chat.js';
import { ScreenshotContextValuePick } from './chatContext.js';

export class DesktopScreenshotContextValuePick extends ScreenshotContextValuePick {
    constructor(
        @IHostService hostService: IHostService,
        @IScreenshotToolService
        private readonly _screenshotToolService: IScreenshotToolService
    ) {
        super(hostService);
    }

    override async asAttachment(widget: IChatWidget): Promise<IChatRequestVariableEntry | undefined> {
        if (!this._screenshotToolService.isSupported) {
            return super.asAttachment(widget);
        }
        const stopWatch = StopWatch.create(false);
        const result = await this._screenshotToolService.capture(getWindow(widget.domNode));
        widget.focusInput();
        if (result.kind !== 'captured') {
            this._logCapture(result.kind, result.mode, stopWatch);
            return undefined;
        }
        const { data, mimeType } = getScreenshotToolImageData(result.image);
        this._logCapture('attached', result.mode, stopWatch);
        const entry = { ...convertBufferToScreenshotVariable(data, mimeType), id: generateUuid() };
        this._screenshotToolService.registerEditableAttachment(entry, {
            original: result.image,
            annotationState: undefined
        });
        return entry;
    }

    private _logCapture(outcome: ScreenshotToolOutcome, mode: ScreenshotToolMode, stopWatch: StopWatch): void {
        this._screenshotToolService.logCapture({
            entryPoint: ScreenshotToolEntryPoint.ChatAddContext,
            outcome,
            mode,
            durationMs: stopWatch.elapsed()
        });
    }
}

export class ScreenshotContextContribution extends Disposable {
    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @IChatContextPickService contextPickService: IChatContextPickService
    ) {
        super();
        this._register(
            contextPickService.registerChatContextItem(
                instantiationService.createInstance(DesktopScreenshotContextValuePick)
            )
        );
    }
}
