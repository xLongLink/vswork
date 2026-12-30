/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { ILogger, ILoggerOptions, ILoggerResource, LogLevel } from '@vswork/platform/log/common/log.js';
import { SpdLogLogger } from '@vswork/platform/log/node/spdlogLog.js';

import { ExtHostLoggerService as BaseExtHostLoggerService } from '../common/extHostLoggerService.js';

export class ExtHostLoggerService extends BaseExtHostLoggerService {
    protected override doCreateLogger(resource: URI, logLevel: LogLevel, options?: ILoggerOptions): ILogger {
        if (resource.scheme === Schemas.file) {
            /* Create the logger in the Extension Host process to prevent loggers (log, output channels...) traffic  over IPC */
            return new SpdLogLogger(
                options?.name || generateUuid(),
                resource.fsPath,
                !options?.donotRotate,
                !!options?.donotUseFormatters,
                logLevel
            );
        }
        return super.doCreateLogger(resource, logLevel, options);
    }

    override registerLogger(resource: ILoggerResource): void {
        super.registerLogger(resource);
        this._proxy.$registerLogger(resource)?.catch(onUnexpectedError);
    }

    override deregisterLogger(resource: URI): void {
        super.deregisterLogger(resource);
        this._proxy.$deregisterLogger(resource)?.catch(onUnexpectedError);
    }
}
