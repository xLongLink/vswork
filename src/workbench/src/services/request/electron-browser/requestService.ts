/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { localize } from '@vswork/core/nls.js';
import { IRequestContext, IRequestOptions } from '@vswork/core/parts/request/common/request.js';
import { request } from '@vswork/core/parts/request/common/requestImpl.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILoggerService } from '@vswork/platform/log/common/log.js';
import { LogService } from '@vswork/platform/log/common/logService.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import {
    AbstractRequestService,
    AuthInfo,
    Credentials,
    IRequestService
} from '@vswork/platform/request/common/request.js';

import { windowLogGroup } from '../../log/common/logConstants.js';

export class NativeRequestService extends AbstractRequestService implements IRequestService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @ILoggerService loggerService: ILoggerService
    ) {
        const logger = loggerService.createLogger(`network`, {
            name: localize('network', 'Network'),
            group: windowLogGroup
        });
        const logService = new LogService(logger);
        super(logService);
        this._register(logger);
        this._register(logService);
    }

    async request(options: IRequestOptions, token: CancellationToken): Promise<IRequestContext> {
        if (!options.proxyAuthorization) {
            options.proxyAuthorization =
                this.configurationService.inspect<string>('http.proxyAuthorization').userLocalValue;
        }
        return this.logAndRequest(options, () => request(options, token, () => navigator.onLine));
    }

    async resolveProxy(url: string): Promise<string | undefined> {
        return this.nativeHostService.resolveProxy(url);
    }

    async lookupAuthorization(authInfo: AuthInfo): Promise<Credentials | undefined> {
        return this.nativeHostService.lookupAuthorization(authInfo);
    }

    async lookupKerberosAuthorization(url: string): Promise<string | undefined> {
        return this.nativeHostService.lookupKerberosAuthorization(url);
    }

    async loadCertificates(): Promise<string[]> {
        return this.nativeHostService.loadCertificates();
    }
}

registerSingleton(IRequestService, NativeRequestService, InstantiationType.Delayed);
