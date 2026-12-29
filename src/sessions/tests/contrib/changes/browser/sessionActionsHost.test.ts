/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { AgentHostPullRequestOperationId } from '@vswork/agents/common/agentHostChangesetOperationService.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { createSessionActionsInstantiationService } from '@vswork/workbench/contrib/sessionChanges/browser/sessionActionsHost.js';
import { IGitHubService } from '@vswork/workbench/contrib/sessions/browser/github/githubService.js';
import { GitHubPullRequestCIModel } from '@vswork/workbench/contrib/sessions/browser/github/models/githubPullRequestCIModel.js';
import { hasWorktreeAndRepositoryContextKey } from '@vswork/workbench/contrib/sessions/browser/sessionScopedContextKeys.js';
import {
    ActiveSessionState,
    IChangesSessionObservables,
    IChangesSessionScope
} from '@vswork/workbench/contrib/sessions/common/changesViewService.js';
import { SessionPrimaryPullRequestOperationContext } from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { ISessionChangeset, ISessionChangesetOperation } from '@vswork/workbench/services/sessions/common/session.js';
import { workbenchInstantiationService } from '@vswork/workbench/tests/browser/workbenchTestServices.js';

suite('Session Actions Host', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('evaluates the session action context keys of the scoped session on a child context key service', () => {
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const globalService = disposables.add(new ContextKeyService(new TestConfigurationService()));
        instantiationService.stub(IContextKeyService, globalService);
        instantiationService.stub(
            IGitHubService,
            upcastPartial<IGitHubService>({
                getSessionPullRequest: () =>
                    upcastPartial<ReturnType<IGitHubService['getSessionPullRequest']>>({
                        pullRequestCIObs: constObservable(
                            upcastPartial<GitHubPullRequestCIModel>({
                                checks: constObservable([]),
                                requiredChecks: constObservable(undefined),
                                fixRequested: observableValue('fixRequested', false)
                            })
                        )
                    })
            })
        );
        const changeset = upcastPartial<ISessionChangeset>({
            operations: constObservable([
                upcastPartial<ISessionChangesetOperation>({ id: AgentHostPullRequestOperationId.Merge, scopes: [] })
            ])
        });
        const scope = upcastPartial<IChangesSessionScope>({
            session: constObservable(undefined),
            chat: constObservable(undefined),
            changes: upcastPartial<IChangesSessionObservables>({
                changesObs: constObservable([]),
                changesetsLoadingObs: constObservable(false),
                changesetOperationsObs: constObservable([]),
                loadingObs: constObservable(false),
                changesetObs: constObservable(changeset),
                operationsChangesetObs: constObservable(changeset),
                repositoriesObs: constObservable([]),
                repositoryObs: constObservable(undefined),
                stateObs: constObservable(upcastPartial<ActiveSessionState>({ hasOpenPullRequest: true }))
            })
        });

        const host = createSessionActionsInstantiationService(
            instantiationService,
            document.createElement('div'),
            scope
        );
        disposables.add(host.store);

        const childService = host.instantiationService.invokeFunction((accessor) => accessor.get(IContextKeyService));
        assert.deepStrictEqual(
            {
                child: SessionPrimaryPullRequestOperationContext.getValue(childService),
                global: SessionPrimaryPullRequestOperationContext.getValue(globalService)
            },
            { child: AgentHostPullRequestOperationId.Merge, global: undefined }
        );
    });

    test('does not leak the active session context keys of the global service into the scoped one', () => {
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const globalService = disposables.add(new ContextKeyService(new TestConfigurationService()));
        instantiationService.stub(IContextKeyService, globalService);
        instantiationService.stub(
            IGitHubService,
            upcastPartial<IGitHubService>({
                getSessionPullRequest: () =>
                    upcastPartial<ReturnType<IGitHubService['getSessionPullRequest']>>({
                        pullRequestCIObs: constObservable(
                            upcastPartial<GitHubPullRequestCIModel>({
                                checks: constObservable([]),
                                requiredChecks: constObservable(undefined),
                                fixRequested: observableValue('fixRequested', false)
                            })
                        )
                    })
            })
        );
        const scope = upcastPartial<IChangesSessionScope>({
            session: constObservable(undefined),
            chat: constObservable(undefined),
            changes: upcastPartial<IChangesSessionObservables>({
                changesObs: constObservable([]),
                changesetsLoadingObs: constObservable(false),
                changesetOperationsObs: constObservable([]),
                loadingObs: constObservable(false),
                changesetObs: constObservable(undefined),
                operationsChangesetObs: constObservable(undefined),
                repositoriesObs: constObservable([]),
                repositoryObs: constObservable(undefined),
                stateObs: constObservable(upcastPartial<ActiveSessionState>({}))
            })
        });
        globalService.createKey(hasWorktreeAndRepositoryContextKey.key, true);

        const host = createSessionActionsInstantiationService(
            instantiationService,
            document.createElement('div'),
            scope
        );
        disposables.add(host.store);

        const childService = host.instantiationService.invokeFunction((accessor) => accessor.get(IContextKeyService));
        assert.deepStrictEqual(
            {
                child: hasWorktreeAndRepositoryContextKey.getValue(childService),
                global: hasWorktreeAndRepositoryContextKey.getValue(globalService)
            },
            { child: false, global: true }
        );
    });
});
