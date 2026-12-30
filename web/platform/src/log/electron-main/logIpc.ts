/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { ResourceMap } from '@vswork/core/common/map.js';
import { URI, UriComponents } from '@vswork/core/common/uri.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';

import { ILogger, ILoggerOptions, ILoggerResource, isLogLevel, log, LogLevel } from '../common/log.js';
import { ILoggerMainService } from './loggerService.js';

export class LoggerChannel extends Disposable implements IServerChannel {
    private readonly loggers = new ResourceMap<ILogger>();

    constructor(private readonly loggerService: ILoggerMainService) {
        super();
        this._register(
            this.loggerService.onDidChangeLoggers(({ removed }) => {
                for (const loggerResource of removed) {
                    this.loggers.delete(loggerResource.resource);
                }
            })
        );
    }

    listen<T>(_: unknown, event: string, windowId?: number): Event<T>;
    listen(_: unknown, event: string, windowId?: number): Event<unknown> {
        switch (event) {
            case 'onDidChangeLoggers':
                return windowId
                    ? this.loggerService.getOnDidChangeLoggersEvent(windowId)
                    : this.loggerService.onDidChangeLoggers;
            case 'onDidChangeLogLevel':
                return windowId
                    ? this.loggerService.getOnDidChangeLogLevelEvent(windowId)
                    : this.loggerService.onDidChangeLogLevel;
            case 'onDidChangeVisibility':
                return windowId
                    ? this.loggerService.getOnDidChangeVisibilityEvent(windowId)
                    : this.loggerService.onDidChangeVisibility;
        }
        throw new Error(`Event not found: ${event}`);
    }

    call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
    call(
        _: unknown,
        ...[command, arg]:
            | ['createLogger', [UriComponents, ILoggerOptions | undefined, number?]]
            | ['log', [UriComponents, [LogLevel, string][]]]
            | ['consoleLog', [LogLevel, unknown[]]]
            | ['setLogLevel', [LogLevel, null?] | [UriComponents, LogLevel]]
            | ['setVisibility', [UriComponents, boolean]]
            | ['registerLogger', [ILoggerResource, number?]]
            | ['deregisterLogger', [UriComponents, number?]]
    ): Promise<void> {
        return asPromise(() => {
            switch (command) {
                case 'createLogger':
                    return this.createLogger(URI.revive(arg[0]), arg[1], arg[2]);
                case 'log':
                    return this.log(URI.revive(arg[0]), arg[1]);
                case 'consoleLog':
                    return this.consoleLog(arg[0], arg[1]);
                case 'setLogLevel':
                    if (isLogLevel(arg[0])) {
                        return this.loggerService.setLogLevel(arg[0]);
                    }
                    if (arg[1] == null) {
                        throw new Error('Missing log level');
                    }
                    return this.loggerService.setLogLevel(URI.revive(arg[0]), arg[1]);
                case 'setVisibility':
                    return this.loggerService.setVisibility(URI.revive(arg[0]), arg[1]);
                case 'registerLogger':
                    return this.loggerService.registerLogger(
                        { ...arg[0], resource: URI.revive(arg[0].resource) },
                        arg[1]
                    );
                case 'deregisterLogger':
                    return this.loggerService.deregisterLogger(URI.revive(arg[0]));
                default:
                    throw new Error(`Call not found: ${String(command)}`);
            }
        });
    }

    private createLogger(file: URI, options: ILoggerOptions | undefined, windowId: number | undefined): void {
        this.loggers.set(file, this.loggerService.createLogger(file, options, windowId));
    }

    private consoleLog(level: LogLevel, args: unknown[]): void {
        let consoleFn = console.log;

        switch (level) {
            case LogLevel.Error:
                consoleFn = console.error;
                break;
            case LogLevel.Warning:
                consoleFn = console.warn;
                break;
            case LogLevel.Info:
                consoleFn = console.info;
                break;
        }

        consoleFn.call(console, ...args);
    }

    private log(file: URI, messages: [LogLevel, string][]): void {
        const logger = this.loggers.get(file);
        if (!logger) {
            // Logger may have been removed while IPC messages were still in flight
            return;
        }
        for (const [level, message] of messages) {
            log(logger, level, message);
        }
    }
}
