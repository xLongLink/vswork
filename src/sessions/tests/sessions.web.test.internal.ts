/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Test entry point for the Sessions workbench with mock services.
// Mirrors sessions.web.main.internal.ts but uses TestSessionsBrowserMain.

import '../src/sessions.web.main.js';
import './web.test.terminal.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { LogLevel } from '@vswork/platform/log/common/log.js';
import { IWorkbenchConstructionOptions } from '@vswork/workbench/browser/web.api.js';

import { DesktopWorkbench } from '../src/browser/desktopWorkbench.js';
import { connectNotificationsActivityBar } from '../src/browser/notificationsActivityBar.contribution.js';
import { create as createTestWorkbench } from './web.test.factory.js';

function create(domElement: HTMLElement, options: IWorkbenchConstructionOptions) {
    return createTestWorkbench(
        domElement,
        options,
        (parent, workbenchOptions, serviceCollection, logService) =>
            new DesktopWorkbench(
                parent,
                { ...workbenchOptions, connectNotificationsActivityBar },
                serviceCollection,
                logService
            )
    );
}

export { create, URI, Event, Emitter, Disposable, LogLevel };
