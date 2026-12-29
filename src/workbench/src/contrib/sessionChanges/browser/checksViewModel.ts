/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '@vswork/core/common/lifecycle.js';
import { derived, IObservable } from '@vswork/core/common/observable.js';
import { ArtifactIntegrationsSettingId } from '@vswork/platform/artifactIntegrations/common/artifactIntegration.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { observableConfigValue } from '@vswork/platform/observable/common/platformObservableUtils.js';

import { ISession } from '../../../services/sessions/common/session.js';
import { IGitHubService } from '../../sessions/browser/github/githubService.js';
import { GitHubPullRequestCIModel } from '../../sessions/browser/github/models/githubPullRequestCIModel.js';
import { IChangesRepository } from '../../sessions/common/changesRepositories.js';

/**
 * The CI model whose checks the Changes view shows: that of the pull request of the repository the Changes show, as
 * their actions are, unless artifact integrations are enabled, in which case the pull request artifact shows the checks
 * instead.
 */
export function getChangesViewChecksObs(
    gitHubService: IGitHubService,
    configurationService: IConfigurationService,
    sessionObs: IObservable<ISession | undefined>,
    repositoryObs: IObservable<IChangesRepository | undefined>
): IObservable<GitHubPullRequestCIModel | undefined> {
    const artifactIntegrationsEnabled = observableConfigValue(
        ArtifactIntegrationsSettingId,
        false,
        configurationService
    );
    const pullRequestCIObs = gitHubService.getSessionPullRequest(sessionObs, repositoryObs).pullRequestCIObs;
    return derived((reader) =>
        artifactIntegrationsEnabled.read(reader) === true ? undefined : pullRequestCIObs.read(reader)
    );
}

export class ChecksViewModel extends Disposable {
    readonly checksObs: IObservable<GitHubPullRequestCIModel | undefined>;

    constructor(
        sessionObs: IObservable<ISession | undefined>,
        repositoryObs: IObservable<IChangesRepository | undefined>,
        @IGitHubService gitHubService: IGitHubService,
        @IConfigurationService configurationService: IConfigurationService
    ) {
        super();

        this.checksObs = getChangesViewChecksObs(gitHubService, configurationService, sessionObs, repositoryObs);
    }
}
