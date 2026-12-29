/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { bindSessionActionContextKeys } from '@vswork/workbench/contrib/sessionChanges/browser/sessionActionContextKeys.js';
import { IGitHubService } from '@vswork/workbench/contrib/sessions/browser/github/githubService.js';
import { IChangesViewService } from '@vswork/workbench/contrib/sessions/common/changesViewService.js';
import { getMainWindowHost, ISessionHostService } from '@vswork/workbench/services/sessions/browser/sessionHost.js';

/** Binds the session action context keys of the main window host's session on the global context key service. */
class ActiveSessionActionContextKeysContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.sessions.activeSessionActionContextKeys';

    constructor(
        @IInstantiationService instantiationService: IInstantiationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @ISessionHostService sessionHostService: ISessionHostService,
        @IChangesViewService changesViewService: IChangesViewService,
        @IGitHubService gitHubService: IGitHubService
    ) {
        super();
        const mainWindowHost = getMainWindowHost(sessionHostService);
        this._register(
            bindSessionActionContextKeys(
                instantiationService,
                {
                    session: mainWindowHost.session,
                    chat: mainWindowHost.chat,
                    changes: {
                        changesObs: changesViewService.activeSessionChangesObs,
                        changesetsLoadingObs: changesViewService.activeSessionChangesetsLoadingObs,
                        loadingObs: changesViewService.activeSessionLoadingObs,
                        changesetObs: changesViewService.activeSessionChangesetObs,
                        changesetOperationsObs: changesViewService.activeSessionChangesetOperationsObs,
                        stateObs: changesViewService.activeSessionStateObs,
                        operationsChangesetObs: changesViewService.activeSessionOperationsChangesetObs,
                        repositoryObs: changesViewService.activeSessionRepositoryObs
                    },
                    // Of the repository the Changes show, as their actions are
                    pullRequest: gitHubService.getSessionPullRequest(
                        mainWindowHost.session,
                        changesViewService.activeSessionRepositoryObs
                    )
                },
                contextKeyService
            )
        );
    }
}

registerWorkbenchContribution2(
    ActiveSessionActionContextKeysContribution.ID,
    ActiveSessionActionContextKeysContribution,
    WorkbenchPhase.AfterRestored
);
