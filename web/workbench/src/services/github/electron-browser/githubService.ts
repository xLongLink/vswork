/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import '@vswork/platform/github/electron-browser/githubService.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IGitHubAccountClient } from '@vswork/platform/github/common/account/account.js';
import { IGitHubAnonymousClient } from '@vswork/platform/github/common/anonymous/anonymous.js';
import { GitHubClientOptions } from '@vswork/platform/github/common/githubTypes.js';
import { ISharedProcessGitHubService } from '@vswork/platform/github/common/remote/ipc.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import {
    IAuthenticationExtensionsService,
    IAuthenticationService
} from '../../authentication/common/authentication.js';
import { WorkbenchGitHubService } from '../browser/githubService.js';
import { IWorkbenchGitHubService } from '../common/githubService.js';

export class NativeWorkbenchGitHubService extends WorkbenchGitHubService {
    constructor(
        @IAuthenticationService authenticationService: IAuthenticationService,
        @IDefaultAccountService defaultAccountService: IDefaultAccountService,
        @ILogService logService: ILogService,
        @ITelemetryService telemetryService: ITelemetryService,
        @IProductService productService: IProductService,
        @IConfigurationService configurationService: IConfigurationService,
        @IAuthenticationExtensionsService
        authenticationExtensionsService: IAuthenticationExtensionsService,
        @ISharedProcessGitHubService
        private readonly sharedGitHubService: ISharedProcessGitHubService
    ) {
        super(
            authenticationService,
            defaultAccountService,
            logService,
            telemetryService,
            productService,
            configurationService,
            authenticationExtensionsService
        );
    }

    override acquireAnonymousApiClient(cancellationToken: CancellationToken): Promise<IGitHubAnonymousClient> {
        return this.sharedGitHubService.acquireAnonymousClient(cancellationToken);
    }

    protected override acquireApiClient(
        options: GitHubClientOptions,
        cancellationToken: CancellationToken
    ): Promise<IGitHubAccountClient> {
        return this.sharedGitHubService.acquireClient(options.authorization, cancellationToken);
    }
}

registerSingleton(IWorkbenchGitHubService, NativeWorkbenchGitHubService, InstantiationType.Delayed);
