/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getRecentDisposableResizeObserverContextForLoopError } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { ErrorNoTelemetry } from '@vswork/core/common/errors.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';

import BaseErrorTelemetry, { ErrorEvent } from '../common/errorTelemetry.js';

export default class ErrorTelemetry extends BaseErrorTelemetry {
    protected override installErrorListeners(): void {
        let oldOnError: OnErrorEventHandler;
        const onUncaughtError = this._onUncaughtError.bind(this);
        if (typeof mainWindow.onerror === 'function') {
            oldOnError = mainWindow.onerror;
        }
        mainWindow.onerror = function (
            message: Event | string,
            filename?: string,
            line?: number,
            column?: number,
            error?: Error
        ) {
            onUncaughtError(typeof message === 'string' ? message : message.type, filename, line, column, error);
            oldOnError?.apply(this, [message, filename, line, column, error]);
        };
        this._disposables.add(
            toDisposable(() => {
                if (oldOnError) {
                    mainWindow.onerror = oldOnError;
                }
            })
        );
    }

    private _onUncaughtError(msg: string, file?: string, line?: number, column?: number, err?: Error): void {
        const data: ErrorEvent = { callstack: msg, msg, file, line, column };

        if (err) {
            // If it's the no telemetry error it doesn't get logged
            const skipTelemetry: boolean = ErrorNoTelemetry.isErrorNoTelemetry(err);
            if (skipTelemetry) {
                return;
            }

            const { name, message } = err;
            const stack: unknown = err.stack;
            data.uncaught_error_name = name;
            if (message) {
                data.uncaught_error_msg = message;
            }
            if (Array.isArray(stack)) {
                data.callstack = err.stack = stack.join('\n');
            } else if (typeof stack === 'string' && stack) {
                data.callstack = stack;
            }
        }

        // The browser does not expose which observer or skipped target caused a
        // ResizeObserver loop warning. Include the wrapped observers that ran
        // recently as delivery context instead of falsely attributing the loop
        // to whichever callback happened to run last.
        const resizeObserverContext = getRecentDisposableResizeObserverContextForLoopError(msg);
        if (resizeObserverContext) {
            data.msg = resizeObserverContext;
            data.callstack = resizeObserverContext;
        }

        this._enqueue(data);
    }
}
