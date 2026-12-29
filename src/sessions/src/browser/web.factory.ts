/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isNonEmptyArray } from '@vswork/core/common/arrays.js';
import { DeferredPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { mark } from '@vswork/core/common/performance.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IWorkbench, IWorkbenchConstructionOptions } from '@vswork/workbench/browser/web.api.js';

import { SessionsBrowserMain } from './web.main.js';
import type { SessionsWorkbenchFactory } from './workbenchFactory.js';

const workbenchPromise = new DeferredPromise<IWorkbench>();

/**
 * Creates the Sessions workbench with the provided options in the provided container.
 */
export function create(
    domElement: HTMLElement,
    options: IWorkbenchConstructionOptions,
    workbenchFactory: SessionsWorkbenchFactory
): IDisposable {
    mark('code/didLoadWorkbenchMain');

    // Register embedder commands (same as workbench/browser/web.factory.ts)
    const commands = options.commands;
    if (isNonEmptyArray(commands)) {
        for (const command of commands) {
            CommandsRegistry.registerCommand(command.id, (_accessor, ...args) => {
                return command.handler(...args);
            });

            if (command.label) {
                MenuRegistry.appendMenuItem(MenuId.CommandPalette, {
                    command: { id: command.id, title: command.label }
                });
            }
        }
    }

    let instantiatedWorkbench: IWorkbench | undefined = undefined;
    new SessionsBrowserMain(domElement, options, workbenchFactory)
        .open()
        .then((workbench) => {
            instantiatedWorkbench = workbench;
            void workbenchPromise.complete(workbench);
        })
        .catch(onUnexpectedError);

    return toDisposable(() => {
        if (instantiatedWorkbench) {
            instantiatedWorkbench.shutdown()?.catch(onUnexpectedError);
        } else {
            workbenchPromise.p.then((w) => w.shutdown()).catch(onUnexpectedError);
        }
    });
}
