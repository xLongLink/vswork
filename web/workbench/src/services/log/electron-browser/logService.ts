/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import {
    ConsoleLogger,
    ILogger,
    isDevConsoleLogForwardingEnabled,
    registerDevConsoleLogForwarder
} from '@vswork/platform/log/common/log.js';
import { LoggerChannelClient } from '@vswork/platform/log/common/logIpc.js';
import { LogService } from '@vswork/platform/log/common/logService.js';

import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { windowLogGroup, windowLogId } from '../common/logConstants.js';

export class NativeLogService extends LogService {
    constructor(loggerService: LoggerChannelClient, environmentService: INativeWorkbenchEnvironmentService) {
        const disposables = new DisposableStore();

        const fileLogger = disposables.add(
            loggerService.createLogger(environmentService.logFile, {
                id: windowLogId,
                name: windowLogGroup.name,
                group: windowLogGroup
            })
        );

        let consoleLogger: ILogger;
        if (environmentService.isExtensionDevelopment && !!environmentService.extensionTestsLocationURI) {
            // Extension development test CLI: forward everything to main side
            consoleLogger = loggerService.createConsoleMainLogger();
        } else {
            // Normal mode: Log to console
            consoleLogger = new ConsoleLogger(fileLogger.getLevel());
        }

        super(fileLogger, [consoleLogger]);

        if (!environmentService.isBuilt && isDevConsoleLogForwardingEnabled) {
            this._register(registerDevConsoleLogForwarder(this));
        }

        this._register(disposables);
    }
}
