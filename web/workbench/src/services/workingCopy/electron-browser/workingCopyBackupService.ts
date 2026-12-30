/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';

import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { ILifecycleService } from '../../lifecycle/common/lifecycle.js';
import { IWorkingCopyBackupService } from '../common/workingCopyBackup.js';
import { WorkingCopyBackupService } from '../common/workingCopyBackupService.js';
import { NativeWorkingCopyBackupTracker } from './workingCopyBackupTracker.js';

export class NativeWorkingCopyBackupService extends WorkingCopyBackupService {
    constructor(
        @INativeWorkbenchEnvironmentService
        environmentService: INativeWorkbenchEnvironmentService,
        @IFileService fileService: IFileService,
        @ILogService logService: ILogService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService
    ) {
        super(
            environmentService.backupPath
                ? URI.file(environmentService.backupPath).with({
                      scheme: environmentService.userRoamingDataHome.scheme
                  })
                : undefined,
            fileService,
            logService
        );

        this.registerListeners();
    }

    private registerListeners(): void {
        // Lifecycle: ensure to prolong the shutdown for as long
        // as pending backup operations have not finished yet.
        // Otherwise, we risk writing partial backups to disk.
        this._register(
            this.lifecycleService.onWillShutdown((event) =>
                event.join(this.joinBackups(), {
                    id: 'join.workingCopyBackups',
                    label: localize('join.workingCopyBackups', 'Backup working copies')
                })
            )
        );
    }
}

// Register Service
registerSingleton(IWorkingCopyBackupService, NativeWorkingCopyBackupService, InstantiationType.Eager);

// Register Backup Tracker
registerWorkbenchContribution2(
    NativeWorkingCopyBackupTracker.ID,
    NativeWorkingCopyBackupTracker,
    WorkbenchPhase.BlockStartup
);
