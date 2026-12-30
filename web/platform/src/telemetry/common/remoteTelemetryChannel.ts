/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { IServerTelemetryService } from './serverTelemetryService.js';
import { ITelemetryData, TelemetryLevel } from './telemetry.js';
import { ITelemetryAppender } from './telemetryUtils.js';

export class ServerTelemetryChannel extends Disposable implements IServerChannel {
    constructor(
        private readonly telemetryService: IServerTelemetryService,
        private readonly telemetryAppender: ITelemetryAppender | null
    ) {
        super();
    }

    call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
    async call(
        _: unknown,
        ...[command, arg]:
            | ['updateTelemetryLevel', { telemetryLevel: TelemetryLevel }]
            | ['logTelemetry', { eventName: string; data: ITelemetryData }]
            | ['flushTelemetry' | 'ping']
    ): Promise<void> {
        switch (command) {
            case 'updateTelemetryLevel': {
                const { telemetryLevel } = arg;
                return this.telemetryService.updateInjectedTelemetryLevel(telemetryLevel);
            }

            case 'logTelemetry': {
                const { eventName, data } = arg;
                // Logging is done directly to the appender instead of through the telemetry service
                // as the data sent from the client has already had common properties added to it and
                // has already been sent to the telemetry output channel
                return this.telemetryAppender?.log(eventName, data);
            }

            case 'flushTelemetry': {
                return this.telemetryAppender?.flush();
            }

            case 'ping': {
                return;
            }
            default:
                throw new Error(`IPC Command ${String(command)} not found`);
        }
    }

    listen<T>(_: unknown, _event: string, _arg?: unknown): Event<T> {
        throw new Error('Not supported');
    }

    /**
     * Disposing the channel also disables the telemetryService as there is
     * no longer a way to control it
     */
    public override dispose(): void {
        this.telemetryService.updateInjectedTelemetryLevel(TelemetryLevel.NONE)?.catch(onUnexpectedError);
        super.dispose();
    }
}
