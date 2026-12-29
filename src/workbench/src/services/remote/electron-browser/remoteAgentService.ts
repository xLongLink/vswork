/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { INotificationService, IPromptChoice, Severity } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IRemoteAuthorityResolverService,
    RemoteAuthorityResolverError,
    RemoteConnectionType
} from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IRemoteSocketFactoryService } from '@vswork/platform/remote/common/remoteSocketFactoryService.js';
import { ISignService } from '@vswork/platform/sign/common/sign.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';

import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import { AbstractRemoteAgentService } from '../common/abstractRemoteAgentService.js';
import { IRemoteAgentService } from '../common/remoteAgentService.js';

export class RemoteAgentService extends AbstractRemoteAgentService implements IRemoteAgentService {
    constructor(
        @IRemoteSocketFactoryService
        remoteSocketFactoryService: IRemoteSocketFactoryService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IProductService productService: IProductService,
        @IRemoteAuthorityResolverService
        remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        @ISignService signService: ISignService,
        @ILogService logService: ILogService
    ) {
        super(
            remoteSocketFactoryService,
            userDataProfileService,
            environmentService,
            productService,
            remoteAuthorityResolverService,
            signService,
            logService
        );
    }
}

class RemoteConnectionFailureNotificationContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.nativeRemoteConnectionFailureNotification';

    constructor(
        @IRemoteAgentService
        private readonly _remoteAgentService: IRemoteAgentService,
        @INotificationService notificationService: INotificationService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @ITelemetryService telemetryService: ITelemetryService,
        @INativeHostService nativeHostService: INativeHostService,
        @IRemoteAuthorityResolverService
        private readonly _remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        @IOpenerService openerService: IOpenerService
    ) {
        // Let's cover the case where connecting to fetch the remote extension info fails
        this._remoteAgentService.getRawEnvironment().then(undefined, (err) => {
            if (!RemoteAuthorityResolverError.isHandled(err)) {
                const choices: IPromptChoice[] = [
                    {
                        label: nls.localize('devTools', 'Open Developer Tools'),
                        run: () => nativeHostService.openDevTools()
                    }
                ];
                const troubleshootingURL = this._getTroubleshootingURL();
                if (troubleshootingURL) {
                    choices.push({
                        label: nls.localize('directUrl', 'Open in browser'),
                        run: () => openerService.open(troubleshootingURL, { openExternal: true })
                    });
                }
                notificationService.prompt(
                    Severity.Error,
                    nls.localize(
                        'connectionError',
                        'Failed to connect to the remote extension host server (Error: {0})',
                        err ? (err as Error).message : ''
                    ),
                    choices
                );
            }
        });
    }

    private _getTroubleshootingURL(): URI | null {
        const remoteAgentConnection = this._remoteAgentService.getConnection();
        if (!remoteAgentConnection) {
            return null;
        }
        const connectionData = this._remoteAuthorityResolverService.getConnectionData(
            remoteAgentConnection.remoteAuthority
        );
        if (!connectionData || connectionData.connectTo.type !== RemoteConnectionType.WebSocket) {
            return null;
        }
        return URI.from({
            scheme: 'http',
            authority: `${connectionData.connectTo.host}:${connectionData.connectTo.port}`,
            path: `/version`
        });
    }
}

registerWorkbenchContribution2(
    RemoteConnectionFailureNotificationContribution.ID,
    RemoteConnectionFailureNotificationContribution,
    WorkbenchPhase.BlockRestore
);
