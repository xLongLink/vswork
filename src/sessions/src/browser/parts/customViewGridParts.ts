/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getClientArea } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ICustomViewDescriptor } from '@vswork/workbench/contrib/sessions/browser/customView.js';
import { createMainWindowInstantiationService } from '@vswork/workbench/services/sessions/browser/sessionHost.js';

import { ICustomViewGridPartService } from '../../services/customView/browser/customViewGridPartService.js';
import { IAgentWorkbenchLayoutService } from '../workbench.js';
import { CustomViewGridPart } from './customViewGridPart.js';
import { MobileCustomViewGridPart } from './mobile/mobileCustomViewGridPart.js';

/**
 * Owns the lifecycle of the {@link CustomViewGridPart}. Selects the mobile vs.
 * desktop variant from the layout service's viewport class at construction time.
 * Registered as an eager singleton so the part registers itself with the workbench
 * layout service before the workbench starts laying out parts.
 */
export class CustomViewGridParts extends Disposable implements ICustomViewGridPartService {
    declare readonly _serviceBrand: undefined;

    private readonly _mainPart: CustomViewGridPart;

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @IAgentWorkbenchLayoutService layoutService: IAgentWorkbenchLayoutService
    ) {
        super();

        const isPhoneLayout = layoutService.initialViewportClass
            ? layoutService.initialViewportClass === 'phone'
            : getClientArea(mainWindow.document.body).width < 640;

        const mainWindowInstantiationService = this._register(
            createMainWindowInstantiationService(instantiationService)
        );
        this._mainPart = this._register(
            mainWindowInstantiationService.createInstance(isPhoneLayout ? MobileCustomViewGridPart : CustomViewGridPart)
        );
    }

    setView(descriptor: ICustomViewDescriptor | undefined): void {
        this._mainPart.setView(descriptor);
    }

    focusActiveView(): void {
        this._mainPart.focus();
    }
}

registerSingleton(ICustomViewGridPartService, CustomViewGridParts, InstantiationType.Eager);
