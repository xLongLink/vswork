/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { handleAsync, onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IV8Profile } from '@vswork/platform/profiling/common/profiling.js';
import {
    IProfileAnalysisWorkerService,
    ProfilingOutput
} from '@vswork/platform/profiling/electron-browser/profileAnalysisWorkerService.js';

import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';
import { parseExtensionDevOptions } from '../../../services/extensions/common/extensionDevOptions.js';
import { ITimerService } from '../../../services/timer/browser/timerService.js';

export class RendererProfiling {
    static readonly ID = 'workbench.contrib.rendererProfiling';

    private _observer?: PerformanceObserver;

    constructor(
        @INativeWorkbenchEnvironmentService
        private readonly _environmentService: INativeWorkbenchEnvironmentService,
        @IFileService private readonly _fileService: IFileService,
        @ILogService private readonly _logService: ILogService,
        @INativeHostService nativeHostService: INativeHostService,
        @ITimerService timerService: ITimerService,
        @IConfigurationService configService: IConfigurationService,
        @IProfileAnalysisWorkerService
        profileAnalysisService: IProfileAnalysisWorkerService
    ) {
        const devOpts = parseExtensionDevOptions(_environmentService);
        if (devOpts.isExtensionDevTestFromCli) {
            // disabled when running extension tests
            return;
        }

        timerService.perfBaseline
            .then((perfBaseline) => {
                const baselineMessage = `[perf] Render performance baseline is ${perfBaseline}ms`;
                if (_environmentService.isBuilt) {
                    _logService.info(baselineMessage);
                } else {
                    _logService.trace(baselineMessage);
                }

                if (perfBaseline < 0) {
                    // too slow
                    return;
                }

                // SLOW threshold
                const slowThreshold = perfBaseline * 10; // ~10 frames at 64fps on MY machine

                const obs = new PerformanceObserver(
                    handleAsync(async (list) => {
                        obs.takeRecords();
                        const maxDuration = list
                            .getEntries()
                            .map((e) => e.duration)
                            .reduce((p, c) => Math.max(p, c), 0);

                        if (maxDuration < slowThreshold) {
                            return;
                        }

                        if (!configService.getValue('application.experimental.rendererProfiling')) {
                            _logService.debug(
                                `[perf] SLOW task detected (${maxDuration}ms) but renderer profiling is disabled via 'application.experimental.rendererProfiling'`
                            );
                            return;
                        }

                        const sessionId = generateUuid();

                        _logService.warn(
                            `[perf] Renderer reported VERY LONG TASK (${maxDuration}ms), starting profiling session '${sessionId}'`
                        );

                        // pause observation, we'll take a detailed look
                        obs.disconnect();

                        // profile renderer for 5secs, analyse, and take action depending on the result
                        for (let i = 0; i < 3; i++) {
                            try {
                                const profile = await nativeHostService.profileRenderer(sessionId, 5000);
                                const output = await profileAnalysisService.analyseBottomUp(
                                    profile,
                                    (_url) => '<<renderer>>',
                                    perfBaseline,
                                    true
                                );
                                if (output === ProfilingOutput.Interesting) {
                                    this._store(profile, sessionId)?.catch(onUnexpectedError);
                                    break;
                                }

                                timeout(15000)?.catch(onUnexpectedError); // wait 15s
                            } catch (err) {
                                _logService.error(toError(err));
                                break;
                            }
                        }

                        // reconnect the observer
                        obs.observe({ entryTypes: ['longtask'] });
                    })
                );

                obs.observe({ entryTypes: ['longtask'] });
                this._observer = obs;
            })
            .catch(onUnexpectedError);
    }

    dispose(): void {
        this._observer?.disconnect();
    }

    private async _store(profile: IV8Profile, sessionId: string): Promise<void> {
        const path = joinPath(
            this._environmentService.tmpDir,
            `renderer-${Math.random().toString(16).slice(2, 8)}.cpuprofile.json`
        );
        await this._fileService.writeFile(path, VSBuffer.fromString(JSON.stringify(profile)));
        this._logService.info(`[perf] stored profile to DISK '${path.toString()}'`, sessionId);
    }
}
