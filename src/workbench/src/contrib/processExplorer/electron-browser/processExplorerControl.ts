/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IProcessService, IResolvedProcessInformation } from '@vswork/platform/process/common/process.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';

import { ProcessExplorerControl } from '../browser/processExplorerControl.js';

export class NativeProcessExplorerControl extends ProcessExplorerControl {
    constructor(
        container: HTMLElement,
        @IInstantiationService instantiationService: IInstantiationService,
        @IProductService productService: IProductService,
        @IContextMenuService contextMenuService: IContextMenuService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @ICommandService commandService: ICommandService,
        @IProcessService private readonly processService: IProcessService,
        @IClipboardService clipboardService: IClipboardService
    ) {
        super(instantiationService, productService, contextMenuService, commandService, clipboardService);

        this.create(container);
    }

    protected override killProcess(pid: number, signal: string): Promise<void> {
        return this.nativeHostService.killProcess(pid, signal);
    }

    protected override resolveProcesses(): Promise<IResolvedProcessInformation> {
        return this.processService.resolveProcesses();
    }
}
