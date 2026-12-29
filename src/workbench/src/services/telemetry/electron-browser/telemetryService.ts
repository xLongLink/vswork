/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { process } from '@vswork/core/parts/sandbox/electron-browser/globals.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IRequestService, NO_FETCH_TELEMETRY } from '@vswork/platform/request/common/request.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import {
    ClassifiedEvent,
    IGDPRProperty,
    OmitMetadata,
    StrictPropertyCheck
} from '@vswork/platform/telemetry/common/gdprTypings.js';
import { ITelemetryData, ITelemetryService, TelemetryLevel } from '@vswork/platform/telemetry/common/telemetry.js';
import { TelemetryAppenderClient } from '@vswork/platform/telemetry/common/telemetryIpc.js';
import {
    ITelemetryServiceConfig,
    TelemetryService as BaseTelemetryService
} from '@vswork/platform/telemetry/common/telemetryService.js';
import {
    getPiiPathsFromEnvironment,
    getUserContentPathsFromEnvironment,
    isInternalTelemetry,
    NullTelemetryService,
    supportsTelemetry
} from '@vswork/platform/telemetry/common/telemetryUtils.js';

import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { resolveWorkbenchCommonProperties } from '../common/workbenchCommonProperties.js';
import { experimentsEnabled } from '../common/workbenchTelemetryUtils.js';

export class TelemetryService extends Disposable implements ITelemetryService {
    declare readonly _serviceBrand: undefined;

    private impl: ITelemetryService;
    public readonly sendErrorTelemetry: boolean;

    get sessionId(): string {
        return this.impl.sessionId;
    }
    get machineId(): string {
        return this.impl.machineId;
    }
    get sqmId(): string {
        return this.impl.sqmId;
    }
    get devDeviceId(): string {
        return this.impl.devDeviceId;
    }
    get firstSessionDate(): string {
        return this.impl.firstSessionDate;
    }
    get msftInternal(): boolean | undefined {
        return this.impl.msftInternal;
    }

    constructor(
        @INativeWorkbenchEnvironmentService
        environmentService: INativeWorkbenchEnvironmentService,
        @IProductService productService: IProductService,
        @ISharedProcessService sharedProcessService: ISharedProcessService,
        @IStorageService storageService: IStorageService,
        @IConfigurationService configurationService: IConfigurationService,
        @IRequestService requestService: IRequestService
    ) {
        super();

        if (supportsTelemetry(productService, environmentService)) {
            const isInternal = isInternalTelemetry(productService, configurationService);
            const channel = sharedProcessService.getChannel('telemetryAppender');
            const config: ITelemetryServiceConfig = {
                appenders: [new TelemetryAppenderClient(channel)],
                commonProperties: resolveWorkbenchCommonProperties(
                    storageService,
                    productService,
                    environmentService,
                    environmentService.os.release,
                    environmentService.os.hostname,
                    environmentService.machineId,
                    environmentService.sqmId,
                    environmentService.devDeviceId,
                    isInternal,
                    process
                ),
                piiPaths: getPiiPathsFromEnvironment(environmentService),
                userContentPaths: getUserContentPathsFromEnvironment(environmentService),
                sendErrorTelemetry: true,
                waitForExperimentProperties: experimentsEnabled(
                    configurationService,
                    productService,
                    environmentService
                )
            };

            this.impl = this._register(new BaseTelemetryService(config, configurationService, productService));
        } else {
            this.impl = NullTelemetryService;
        }

        this.sendErrorTelemetry = this.impl.sendErrorTelemetry;

        this._register(
            requestService.onDidCompleteRequest((e) => {
                if (e.callSite === NO_FETCH_TELEMETRY || productService.quality === 'stable') {
                    return;
                }
                type FetchCallClassification = {
                    owner: 'lramos15';
                    comment: 'Tracks fetch requests made through the request service';
                    callSite: {
                        classification: 'SystemMetaData';
                        purpose: 'PerformanceAndHealth';
                        comment: 'The call site that initiated the request.';
                    };
                    latency: {
                        classification: 'SystemMetaData';
                        purpose: 'PerformanceAndHealth';
                        isMeasurement: true;
                        comment: 'Time in milliseconds for the request to complete.';
                    };
                    statusCode: {
                        classification: 'SystemMetaData';
                        purpose: 'PerformanceAndHealth';
                        isMeasurement: true;
                        comment: 'HTTP status code of the response.';
                    };
                };
                type FetchCallEvent = { callSite: string; latency: number; statusCode: number | undefined };
                this.publicLog2<FetchCallEvent, FetchCallClassification>('fetchCall', {
                    callSite: e.callSite,
                    latency: e.latency,
                    statusCode: e.statusCode
                });
            })
        );
    }

    setExperimentProperty(name: string, value: string): void {
        return this.impl.setExperimentProperty(name, value);
    }

    setCommonProperty(name: string, value: string | boolean | undefined): void {
        this.impl.setCommonProperty(name, value);
    }

    get telemetryLevel(): TelemetryLevel {
        return this.impl.telemetryLevel;
    }

    publicLog(eventName: string, data?: ITelemetryData) {
        this.impl.publicLog(eventName, data);
    }

    publicLog2<E extends ClassifiedEvent<OmitMetadata<T>> = never, T extends IGDPRProperty = never>(
        eventName: string,
        data?: StrictPropertyCheck<T, E>
    ) {
        this.publicLog(eventName, data);
    }

    publicLogError(errorEventName: string, data?: ITelemetryData) {
        this.impl.publicLogError(errorEventName, data);
    }

    publicLogError2<E extends ClassifiedEvent<OmitMetadata<T>> = never, T extends IGDPRProperty = never>(
        eventName: string,
        data?: StrictPropertyCheck<T, E>
    ) {
        this.publicLogError(eventName, data);
    }
}

registerSingleton(ITelemetryService, TelemetryService, InstantiationType.Delayed);
