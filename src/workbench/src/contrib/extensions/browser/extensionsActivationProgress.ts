/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { localize } from '@vswork/core/nls.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { NotificationTelemetryId } from '@vswork/platform/notification/common/notificationTelemetry.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';

export class ExtensionActivationProgress implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.extensionActivationProgress';

    private readonly _listener: IDisposable;

    constructor(
        @IExtensionService extensionService: IExtensionService,
        @IProgressService progressService: IProgressService,
        @ILogService logService: ILogService
    ) {
        const options = {
            location: ProgressLocation.Window,
            telemetry: NotificationTelemetryId.ExtensionsActivation,
            title: localize('activation', 'Activating Extensions...')
        };

        let deferred: DeferredPromise<void> | undefined;
        let count = 0;

        this._listener = extensionService.onWillActivateByEvent((e) => {
            logService.trace('onWillActivateByEvent: ', e.event);

            if (!deferred) {
                deferred = new DeferredPromise();
                progressService.withProgress(options, (_) => deferred!.p)?.catch(onUnexpectedError);
            }

            count++;

            Promise.race([e.activation, timeout(5000, CancellationToken.None)])
                .finally(() => {
                    if (--count === 0) {
                        void deferred!.complete(undefined);
                        deferred = undefined;
                    }
                })
                .catch(onUnexpectedError);
        });
    }

    dispose(): void {
        this._listener.dispose();
    }
}
