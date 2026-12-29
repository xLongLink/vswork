/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { mark } from '@vswork/core/common/performance.js';
import { IWorkbench, IWorkbenchConstructionOptions } from '@vswork/workbench/browser/web.api.js';

import type { SessionsWorkbenchFactory } from '../src/browser/workbenchFactory.js';
import { TestSessionsBrowserMain } from './web.test.js';

const workbenchPromise = new DeferredPromise<IWorkbench>();

/**
 * Creates the Sessions workbench with mock services for E2E testing.
 */
export function create(
    domElement: HTMLElement,
    options: IWorkbenchConstructionOptions,
    workbenchFactory: SessionsWorkbenchFactory
): IDisposable {
    mark('code/didLoadWorkbenchMain');

    let instantiatedWorkbench: IWorkbench | undefined = undefined;
    new TestSessionsBrowserMain(domElement, options, workbenchFactory)
        .open()
        .then((workbench) => {
            instantiatedWorkbench = workbench;
            void workbenchPromise.complete(workbench);
        })
        .catch(onUnexpectedError);

    return toDisposable(() => {
        if (instantiatedWorkbench) {
            Promise.resolve(instantiatedWorkbench.shutdown()).catch(onUnexpectedError);
        } else {
            workbenchPromise.p.then((w) => w.shutdown()).catch(onUnexpectedError);
        }
    });
}
