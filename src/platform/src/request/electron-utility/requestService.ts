/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Readable } from 'stream';

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { IRequestContext, IRequestOptions } from '@vswork/core/parts/request/common/request.js';
import { net } from 'electron';

import { IConfigurationService } from '../../configuration/common/configuration.js';
import { INativeEnvironmentService } from '../../environment/common/environment.js';
import { ILogService } from '../../log/common/log.js';
import { RawRequestFactory, RequestService as NodeRequestService } from '../node/requestService.js';

const rawRequest: RawRequestFactory = (options, callback) => {
    const { protocol, headers, hostname, path } = options;
    if (protocol !== 'http:' && protocol !== 'https:') {
        throw new Error('Unsupported request protocol');
    }
    const requestHeaders = Object.fromEntries(
        Object.entries(headers ?? {}).filter((entry): entry is [string, string | string[]] => entry[1] !== undefined)
    );
    const request = net.request({
        ...options,
        protocol,
        headers: requestHeaders,
        hostname: hostname ?? undefined,
        path: path ?? undefined
    });
    request.on('response', (response) => {
        if (response instanceof Readable) {
            callback(response);
        } else {
            request.emit('error', new Error('Expected a readable response'));
        }
    });
    return request;
};

export class RequestService extends NodeRequestService {
    constructor(
        @IConfigurationService configurationService: IConfigurationService,
        @INativeEnvironmentService environmentService: INativeEnvironmentService,
        @ILogService logService: ILogService
    ) {
        super('local', configurationService, environmentService, logService);
    }

    override request(options: IRequestOptions, token: CancellationToken): Promise<IRequestContext> {
        return super.request({ ...(options || {}), getRawRequest: () => rawRequest, isChromiumNetwork: true }, token);
    }
}
