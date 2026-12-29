/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Schemas } from '@vswork/core/common/network.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IPolicyService } from '@vswork/platform/policy/common/policy.js';
import { IRemoteAuthorityResolverService } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { BrowserUserDataProfilesService } from '@vswork/platform/userDataProfile/browser/userDataProfile.js';
import { ICanonicalUriService } from '@vswork/platform/workspace/common/canonicalUri.js';
import { IAnyWorkspaceIdentifier, IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService
} from '@vswork/platform/workspace/common/workspaceTrust.js';
import { getWorkspaceIdentifier } from '@vswork/platform/workspaces/common/workspaceIdentifier.js';
import { IWorkbenchConstructionOptions } from '@vswork/workbench/browser/web.api.js';
import { BrowserMain, IBrowserMainWorkbench } from '@vswork/workbench/browser/web.main.js';
import { AgentsConfigurationService } from '@vswork/workbench/services/configuration/browser/agents/agentsConfigurationService.js';
import { AgentsWorkspaceContextService } from '@vswork/workbench/services/configuration/browser/agents/agentsWorkspaceContextService.js';
import { IWorkbenchConfigurationService } from '@vswork/workbench/services/configuration/common/configuration.js';
import { ConfigurationCache } from '@vswork/workbench/services/configuration/common/configurationCache.js';
import { IBrowserWorkbenchEnvironmentService } from '@vswork/workbench/services/environment/browser/environmentService.js';
import { IRemoteAgentService } from '@vswork/workbench/services/remote/common/remoteAgentService.js';
import { IUserDataProfileService } from '@vswork/workbench/services/userDataProfile/common/userDataProfile.js';
import { CanonicalUriService } from '@vswork/workbench/services/workspaces/common/canonicalUriService.js';
import { IWorkspaceEditingService } from '@vswork/workbench/services/workspaces/common/workspaceEditing.js';
import {
    WorkspaceTrustEnablementService,
    WorkspaceTrustManagementService
} from '@vswork/workbench/services/workspaces/common/workspaceTrust.js';

import type { SessionsWorkbenchFactory } from './workbenchFactory.js';

export class SessionsBrowserMain extends BrowserMain {
    /** Entry points can select a presentation while sharing service initialization. */
    constructor(
        domElement: HTMLElement,
        configuration: IWorkbenchConstructionOptions,
        private readonly workbenchFactory: SessionsWorkbenchFactory
    ) {
        super(domElement, configuration);
    }

    protected override createWorkbench(
        domElement: HTMLElement,
        serviceCollection: ServiceCollection,
        logService: ILogService
    ): IBrowserMainWorkbench {
        return this.workbenchFactory(domElement, undefined, serviceCollection, logService);
    }

    protected override async createWorkspaceConfigAndStorageServices(
        serviceCollection: ServiceCollection,
        _workspace: IAnyWorkspaceIdentifier,
        environmentService: IBrowserWorkbenchEnvironmentService,
        userDataProfileService: IUserDataProfileService,
        _userDataProfilesService: BrowserUserDataProfilesService,
        fileService: FileService,
        _remoteAgentService: IRemoteAgentService,
        uriIdentityService: IUriIdentityService,
        policyService: IPolicyService,
        logService: ILogService,
        remoteAuthorityResolverService: IRemoteAuthorityResolverService
    ): Promise<{ configurationService: IWorkbenchConfigurationService; storageService: IStorageService }> {
        // Use sessions workspace/configuration services instead of the standard
        // WorkspaceService. This mirrors what SessionsMain does on desktop:
        // the agents window manages workspace folders in-memory without creating
        // workspace file watchers or other resources.

        // Workspace — use a stable synthetic workspace identifier for agents
        const workspaceIdentifier = getWorkspaceIdentifier(environmentService.agentSessionsWorkspace);
        const workspaceContextService = new AgentsWorkspaceContextService(workspaceIdentifier, uriIdentityService);

        serviceCollection.set(IWorkspaceContextService, workspaceContextService);
        serviceCollection.set(IWorkspaceEditingService, workspaceContextService);

        // Configuration — AgentsConfigurationService works against the
        // in-memory workspace model rather than a real .code-workspace file on disk.
        const configurationCache = new ConfigurationCache(
            [Schemas.file, Schemas.vscodeUserData],
            environmentService,
            fileService
        );
        const configurationService = new AgentsConfigurationService(
            userDataProfileService,
            workspaceContextService,
            uriIdentityService,
            fileService,
            policyService,
            logService,
            configurationCache,
            environmentService
        );

        try {
            await configurationService.initialize();
        } catch (error) {
            onUnexpectedError(error);
        }

        serviceCollection.set(IWorkbenchConfigurationService, configurationService);

        // Storage
        const storageService = await this.createStorageService(workspaceIdentifier, logService, userDataProfileService);
        serviceCollection.set(IStorageService, storageService);

        // Workspace Trust Service
        const canonicalUriService = this._register(new CanonicalUriService());
        serviceCollection.set(ICanonicalUriService, canonicalUriService);

        const workspaceTrustEnablementService = new WorkspaceTrustEnablementService(
            configurationService,
            environmentService
        );
        serviceCollection.set(IWorkspaceTrustEnablementService, workspaceTrustEnablementService);

        const workspaceTrustManagementService = new WorkspaceTrustManagementService(
            configurationService,
            remoteAuthorityResolverService,
            storageService,
            uriIdentityService,
            environmentService,
            workspaceContextService,
            workspaceTrustEnablementService,
            fileService,
            canonicalUriService,
            logService
        );
        serviceCollection.set(IWorkspaceTrustManagementService, workspaceTrustManagementService);

        return { configurationService, storageService };
    }
}
