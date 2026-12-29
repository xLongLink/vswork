/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { ApiRequestOptions } from '@vswork/platform/github/common/client/request.js';
import { Issue } from '@vswork/platform/github/common/core/issues.js';

import { GitHubApiClient } from '../../../../../services/github/browser/githubApiClient.js';
import { GitHubIssueState, GitHubIssueStateReason, IGitHubIssue } from '../../../common/github/types.js';

export class GitHubIssueFetcher {
    constructor(readonly client: GitHubApiClient) {}

    getIssue(
        owner: string,
        repo: string,
        issueNumber: number,
        token?: CancellationToken,
        options?: ApiRequestOptions
    ): Promise<IGitHubIssue> {
        return this.client.withClient(async (client, cancellationToken) => {
            const issue = await client.issues.get({ owner, repo }, issueNumber, cancellationToken, {
                ...options,
                caller: options?.caller ?? 'githubIssueFetcher'
            });
            return {
                number: issue.number,
                title: issue.title,
                body: issue.body ?? '',
                state: issue.state === 'closed' ? GitHubIssueState.Closed : GitHubIssueState.Open,
                stateReason: mapStateReason(issue.state_reason),
                author: { login: issue.user?.login ?? 'ghost', avatarUrl: issue.user?.avatar_url ?? '' },
                createdAt: issue.created_at,
                updatedAt: issue.updated_at,
                closedAt: issue.closed_at ?? undefined
            };
        }, token);
    }
}

function mapStateReason(value: Issue['state_reason']): GitHubIssueStateReason | undefined {
    switch (value) {
        case 'completed':
            return GitHubIssueStateReason.Completed;
        case 'not_planned':
            return GitHubIssueStateReason.NotPlanned;
        case 'duplicate':
            return GitHubIssueStateReason.Duplicate;
        case 'reopened':
            return GitHubIssueStateReason.Reopened;
        default:
            return undefined;
    }
}
