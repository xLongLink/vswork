/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ISharedProcessService } from '@vswork/platform/ipc/electron-browser/services.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IAllowedMcpServersService } from '@vswork/platform/mcp/common/mcpManagement.js';
import { McpManagementChannelClient } from '@vswork/platform/mcp/common/mcpManagementIpc.js';
import { IMcpResourceScannerService } from '@vswork/platform/mcp/common/mcpResourceScannerService.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import { IRemoteUserDataProfilesService } from '../../userDataProfile/common/remoteUserDataProfiles.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import {
    IWorkbenchMcpManagementService,
    WorkbenchMcpManagementService as BaseWorkbenchMcpManagementService
} from '../common/mcpWorkbenchManagementService.js';
import { IMcpWorkspaceInstallTargetService } from '../common/mcpWorkspaceInstallTargetService.js';

export class WorkbenchMcpManagementService extends BaseWorkbenchMcpManagementService {
    constructor(
        @IAllowedMcpServersService
        allowedMcpServersService: IAllowedMcpServersService,
        @ILogService logService: ILogService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IRemoteUserDataProfilesService
        remoteUserDataProfilesService: IRemoteUserDataProfilesService,
        @IInstantiationService instantiationService: IInstantiationService,
        @ISharedProcessService sharedProcessService: ISharedProcessService,
        @IMcpWorkspaceInstallTargetService
        workspaceInstallTargetService: IMcpWorkspaceInstallTargetService,
        @IMcpResourceScannerService
        mcpResourceScannerService: IMcpResourceScannerService
    ) {
        const mcpManagementService = new McpManagementChannelClient(
            sharedProcessService.getChannel('mcpManagement'),
            allowedMcpServersService,
            logService
        );
        super(
            mcpManagementService,
            allowedMcpServersService,
            logService,
            userDataProfileService,
            uriIdentityService,
            workspaceContextService,
            remoteAgentService,
            userDataProfilesService,
            remoteUserDataProfilesService,
            instantiationService,
            workspaceInstallTargetService,
            mcpResourceScannerService
        );
        this._register(mcpManagementService);
    }
}

registerSingleton(IWorkbenchMcpManagementService, WorkbenchMcpManagementService, InstantiationType.Delayed);
