/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { join } from '@vswork/core/common/path.js';
import { basename, dirname } from '@vswork/core/common/resources.js';
import { Promises } from '@vswork/core/node/pfs.js';
import { IEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

export class LogsDataCleaner extends Disposable {
    constructor(
        @IEnvironmentService
        private readonly environmentService: IEnvironmentService,
        @ILogService private readonly logService: ILogService
    ) {
        super();

        const scheduler = this._register(
            new RunOnceScheduler(() => {
                this.cleanUpOldLogs()?.catch(onUnexpectedError);
            }, 10 * 1000 /* after 10s */)
        );
        scheduler.schedule();
    }

    private async cleanUpOldLogs(): Promise<void> {
        this.logService.trace('[logs cleanup]: Starting to clean up old logs.');

        try {
            const currentLog = basename(this.environmentService.logsHome);
            const logsRoot = dirname(this.environmentService.logsHome.with({ scheme: Schemas.file })).fsPath;
            const logFiles = await Promises.readdir(logsRoot);

            const allSessions = logFiles.filter((logFile) => /^\d{8}T\d{6}$/.test(logFile));
            const oldSessions = allSessions.sort().filter((session) => session !== currentLog);
            const sessionsToDelete = oldSessions.slice(0, Math.max(0, oldSessions.length - 9));

            if (sessionsToDelete.length > 0) {
                this.logService.trace(`[logs cleanup]: Removing log folders '${sessionsToDelete.join(', ')}'`);

                await Promise.all(
                    sessionsToDelete.map((sessionToDelete) => Promises.rm(join(logsRoot, sessionToDelete)))
                );
            }
        } catch (error) {
            onUnexpectedError(error);
        }
    }
}
