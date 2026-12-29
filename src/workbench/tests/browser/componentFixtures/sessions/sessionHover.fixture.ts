/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { tildify } from '@vswork/core/common/labels.js';
import { Schemas } from '@vswork/core/common/network.js';
import { constObservable, IObservable } from '@vswork/core/common/observable.js';
import { OperatingSystem } from '@vswork/core/common/platform.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';

import {
    ISessionSummaryHoverData,
    SessionSummaryHoverWidget
} from '../../../../src/contrib/chat/browser/agentSessions/sessionSummaryHover.js';
import {
    appendNestedStatusHoverSection,
    getSessionSummaryHoverData,
    INestedStatusHoverEntry,
    NestedStatusHoverSection
} from '../../../../src/contrib/sessions/browser/sessionHoverContent.js';
import {
    ISessionsListModelService,
    SessionsListModelService
} from '../../../../src/contrib/sessions/browser/sessionsListModelService.js';
import { ISessionsProvidersService } from '../../../../src/contrib/sessions/browser/sessionsProvidersService.js';
import {
    computePullRequestIcon,
    GitHubPullRequestState
} from '../../../../src/contrib/sessions/common/github/types.js';
import { ISessionsProvider } from '../../../../src/contrib/sessions/common/sessionsProvider.js';
import {
    IChat,
    IGitHubInfo,
    IGitHubPullRequestRef,
    ISession,
    ISessionFileChange,
    ISessionFolder,
    ISessionType,
    ISessionWorkspace,
    SessionStatus,
    SessionTypeAuthRequirement
} from '../../../../src/services/sessions/common/session.js';
import { getSessionApplication } from '../../../../src/services/sessions/common/sessionApplication.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup
} from '../fixtureUtils.js';

import '@vswork/core/browser/ui/hover/hoverWidget.css';
import '@vswork/platform/hover/browser/hover.css';

// ============================================================================
// Mock helpers — the Agents window's data source (ISession)
// ============================================================================

interface IWorkspaceSpec {
    /** Path of the repository the session belongs to. */
    readonly root: string;
    /** Path of the isolated worktree, when the session runs in one. */
    readonly worktree?: string;
    readonly branch?: string;
    readonly pullRequests?: readonly IGitHubPullRequestRef[];
    /** Renders as a cloud workspace, labelled `owner/repo` rather than by path. */
    readonly virtual?: boolean;
}

interface ISessionSpec {
    readonly title: string;
    readonly workspace?: IWorkspaceSpec;
    readonly worktreePending?: boolean;
    readonly changes?: readonly { readonly insertions: number; readonly deletions: number }[];
    readonly sessionType?: string;
    readonly isQuickChat?: boolean;
    /** A session still classified as external. */
    readonly isExternal?: boolean;
    readonly application?: string;
}

function createWorkspace(spec: IWorkspaceSpec): ISessionWorkspace {
    const root = spec.virtual
        ? URI.from({ scheme: 'vscode-vfs', authority: 'github', path: `/${spec.root}` })
        : URI.file(spec.root);
    const gitHubInfo: IGitHubInfo | undefined = spec.pullRequests
        ? { owner: 'microsoft', repo: 'vscode', pullRequests: spec.pullRequests }
        : undefined;

    const folder: ISessionFolder = {
        root,
        workingDirectory: spec.worktree ? URI.file(spec.worktree) : root,
        name: 'vscode',
        description: undefined,
        gitRepository: {
            uri: root,
            workTreeUri: spec.worktree ? URI.file(spec.worktree) : undefined,
            branchName: spec.branch,
            baseBranchName: 'main',
            gitHubInfo: constObservable(gitHubInfo)
        }
    };

    return {
        uri: root,
        label: spec.virtual ? spec.root : 'vscode',
        icon: spec.virtual ? Codicon.repo : Codicon.folder,
        folders: [folder],
        requiresWorkspaceTrust: !spec.virtual,
        isVirtualWorkspace: !!spec.virtual
    };
}

function createSession(spec: ISessionSpec): ISession {
    const changes: readonly ISessionFileChange[] = (spec.changes ?? []).map((change, index) => ({
        uri: URI.file(`/home/user/projects/vscode/src/file${index}.ts`),
        insertions: change.insertions,
        deletions: change.deletions
    }));

    return new (class extends mock<ISession>() {
        override readonly providerId = 'local-agent-host';
        override readonly sessionType = spec.sessionType ?? 'claude';
        override readonly title: IObservable<string> = constObservable(spec.title);
        override readonly workspace: IObservable<ISessionWorkspace | undefined> = constObservable(
            spec.workspace ? createWorkspace(spec.workspace) : undefined
        );
        override readonly worktreePending: IObservable<boolean> = constObservable(!!spec.worktreePending);
        override readonly isQuickChat: IObservable<boolean> = constObservable(!!spec.isQuickChat);
        override readonly isExternal: IObservable<boolean> = constObservable(!!spec.isExternal);
        override readonly application = constObservable(getSessionApplication(spec.application ?? 'vscode'));
        override readonly mainChat = constObservable(
            new (class extends mock<IChat>() {
                override readonly changes = constObservable(changes);
                override readonly changesets = constObservable([]);
            })()
        );
    })();
}

const SESSION_TYPES: readonly ISessionType[] = [
    { id: 'claude', label: 'Claude', icon: Codicon.robot, authRequirement: SessionTypeAuthRequirement.None },
    { id: 'codex', label: 'Codex', icon: Codicon.robot, authRequirement: SessionTypeAuthRequirement.None }
];

const SESSIONS_PROVIDERS_SERVICE = new (class extends mock<ISessionsProvidersService>() {
    override readonly onDidChangeProviders = Event.None;
    override getProvider<T extends ISessionsProvider>(): T | undefined {
        return new (class extends mock<ISessionsProvider>() {
            override readonly id = 'local-agent-host';
            override readonly label = 'Local Agent Host';
            override readonly icon: ThemeIcon = Codicon.vm;
            override readonly sessionTypes = SESSION_TYPES;
        })() as T;
    }
})();

const OPENER_SERVICE = new (class extends mock<IOpenerService>() {
    override open(): Promise<boolean> {
        return Promise.resolve(true);
    }
})();

/** Stands in for the workbench label service: a POSIX home, tildified. */
const LABEL_SERVICE = new (class extends mock<ILabelService>() {
    override getUriLabel(resource: URI): string {
        return resource.scheme === Schemas.file
            ? tildify(resource.path, '/home/user', OperatingSystem.Linux)
            : resource.toString(true);
    }
})();

function pullRequest(
    number: number,
    title: string | undefined,
    state: GitHubPullRequestState | 'draft',
    createdByThisSession = true
): IGitHubPullRequestRef {
    return {
        owner: 'microsoft',
        repo: 'vscode',
        number,
        uri: URI.parse(`https://github.com/microsoft/vscode/pull/${number}`),
        icon: computePullRequestIcon(state),
        title,
        createdByThisSession
    };
}

// ============================================================================
// Rendering
// ============================================================================

/**
 * Mirrors the DOM the hover service builds around HTML content, so the fixture
 * picks up the real hover chrome (border, radius, shadow) around the widget.
 */
function renderInHover(ctx: ComponentFixtureContext, content: HTMLElement): void {
    const { container } = ctx;
    container.style.padding = '24px';
    container.style.backgroundColor = 'var(--vscode-sideBar-background)';

    const hoverContainer = dom.$('div.workbench-hover-container');
    const hover = dom.$('div.monaco-hover.workbench-hover');
    hover.style.position = 'static';
    hover.style.display = 'inline-block';
    const contents = dom.$('div.monaco-hover-content');
    const row = dom.$('div.hover-row.markdown-hover');
    const hoverContents = dom.$('div.hover-contents.html-hover-contents');

    hoverContents.appendChild(content);
    row.appendChild(hoverContents);
    contents.appendChild(row);
    hover.appendChild(contents);
    hoverContainer.appendChild(hover);
    container.appendChild(hoverContainer);
}

/** The Agents window path: ISession → hover data → shared widget. */
function renderSessionHover(ctx: ComponentFixtureContext, spec: ISessionSpec): void {
    const data = getSessionSummaryHoverData(
        createSession(spec),
        SESSIONS_PROVIDERS_SERVICE,
        OPENER_SERVICE,
        LABEL_SERVICE
    );
    renderInHover(ctx, new SessionSummaryHoverWidget(data).domNode);
}

/** Any other data source feeding the same widget, e.g. the editor window. */
function renderHoverData(ctx: ComponentFixtureContext, data: ISessionSummaryHoverData): void {
    renderInHover(ctx, new SessionSummaryHoverWidget(data).domNode);
}

function renderNestedStatus(ctx: ComponentFixtureContext, section: NestedStatusHoverSection, group = false): void {
    const instantiationService = createEditorServices(ctx.disposableStore, {
        colorTheme: ctx.theme,
        additionalServices: (reg) =>
            reg.defineInstance(
                ISessionsListModelService,
                new (class extends mock<ISessionsListModelService>() {
                    override getStatusIcon(
                        status: SessionStatus,
                        isRead: boolean,
                        isArchived: boolean,
                        completedStateIcon?: ThemeIcon
                    ): ThemeIcon {
                        return SessionsListModelService.prototype.getStatusIcon(
                            status,
                            isRead,
                            isArchived,
                            completedStateIcon
                        );
                    }
                })()
            )
    });
    const content = group
        ? dom.$('.session-summary-hover')
        : new SessionSummaryHoverWidget({ title: 'Fix authentication redirect loop', providerLabel: 'Copilot' })
              .domNode;
    ctx.disposableStore.add(appendNestedStatusHoverSection(content, section, instantiationService, () => {}));
    renderInHover(ctx, content);
}

function preview(label: string, status: SessionStatus, categoryName: string, isRead = true): INestedStatusHoverEntry {
    return { label, status, categoryName, isRead, isArchived: false, completedStateIcon: undefined, run: () => {} };
}

// ============================================================================
// Fixtures
// ============================================================================

export default defineThemedFixtureGroup(
    { path: 'sessions/' },
    {
        SessionHover_NestedCounts: defineComponentFixture({
            render: (ctx) =>
                renderNestedStatus(ctx, {
                    kind: 'counts',
                    heading: '8 nested sessions',
                    rows: [
                        { status: SessionStatus.NeedsInput, isRead: true, label: '2 inputs needed' },
                        { status: SessionStatus.Error, isRead: true, label: '1 failed' },
                        { status: SessionStatus.Completed, isRead: false, label: '3 ready to review' },
                        { status: SessionStatus.InProgress, isRead: true, label: '2 working' }
                    ]
                })
        }),
        SessionHover_NestedPreviews: defineComponentFixture({
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (ctx) =>
                renderNestedStatus(ctx, {
                    kind: 'previews',
                    heading: '8 nested sessions',
                    entries: [
                        preview('Review authentication changes', SessionStatus.NeedsInput, 'Needs input'),
                        preview('Fix the redirect test', SessionStatus.NeedsInput, 'Needs input'),
                        preview('Investigate a failing build', SessionStatus.Error, 'Failed'),
                        preview('Update documentation', SessionStatus.Completed, 'Unread', false),
                        preview(
                            'Check browser compatibility across all supported environments before publishing the authentication changes',
                            SessionStatus.Completed,
                            'Unread',
                            false
                        )
                    ],
                    more: { label: '3 more', run: () => {} }
                })
        }),
        SessionHover_GroupPreviews: defineComponentFixture({
            render: (ctx) =>
                renderNestedStatus(
                    ctx,
                    {
                        kind: 'previews',
                        heading: '4 sessions',
                        entries: [
                            preview('Fix authentication redirect loop', SessionStatus.NeedsInput, 'Needs input'),
                            {
                                ...preview('Review pull request', SessionStatus.Completed, 'PR needs attention'),
                                completedStateIcon: computePullRequestIcon(GitHubPullRequestState.Open)
                            },
                            preview('Update onboarding copy', SessionStatus.Completed, 'Unread', false),
                            preview('Add regression tests', SessionStatus.InProgress, 'Working')
                        ],
                        more: undefined
                    },
                    true
                )
        }),
        SessionHover_GroupCounts: defineComponentFixture({
            render: (ctx) =>
                renderNestedStatus(
                    ctx,
                    {
                        kind: 'counts',
                        heading: '3 sessions',
                        rows: [
                            { status: SessionStatus.Completed, isRead: true, label: '1 PRs need attention' },
                            { status: SessionStatus.Completed, isRead: false, label: '1 ready to review' },
                            { status: SessionStatus.InProgress, isRead: true, label: '1 working' }
                        ]
                    },
                    true
                )
        }),
        SessionHover_Folder: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Fix authentication redirect loop',
                    workspace: { root: '/home/user/projects/vscode', branch: 'main' }
                })
        }),
        SessionHover_Worktree: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Fix authentication redirect loop',
                    workspace: {
                        root: '/home/user/projects/vscode',
                        worktree: '/home/user/projects/vscode.worktrees/fix-auth-redirect',
                        branch: 'fix-auth-redirect'
                    },
                    changes: [
                        { insertions: 96, deletions: 12 },
                        { insertions: 36, deletions: 6 }
                    ]
                })
        }),
        SessionHover_WorktreeWithPullRequests: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Fix authentication redirect loop',
                    workspace: {
                        root: '/home/user/projects/vscode',
                        worktree: '/home/user/projects/vscode.worktrees/fix-auth-redirect',
                        branch: 'fix-auth-redirect',
                        pullRequests: [
                            pullRequest(241533, 'Fix authentication redirect loop', GitHubPullRequestState.Open),
                            pullRequest(241540, 'Add a regression test for the redirect loop', 'draft'),
                            pullRequest(
                                241001,
                                'Revert the earlier redirect workaround',
                                GitHubPullRequestState.Merged
                            ),
                            // Inherited from the checkout: never listed.
                            pullRequest(
                                9001,
                                'Unrelated pull request on the same branch',
                                GitHubPullRequestState.Open,
                                false
                            )
                        ]
                    },
                    changes: [
                        { insertions: 96, deletions: 12 },
                        { insertions: 36, deletions: 6 }
                    ]
                })
        }),
        SessionHover_WorktreePending: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Add reconnect backoff to the agent host transport',
                    workspace: { root: '/home/user/projects/agent-host-protocol', branch: 'main' },
                    worktreePending: true
                })
        }),
        SessionHover_CloudWorkspace: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Update onboarding copy',
                    sessionType: 'codex',
                    workspace: {
                        root: 'microsoft/vscode-docs',
                        virtual: true,
                        branch: 'update-onboarding-copy',
                        pullRequests: [pullRequest(87, 'Update onboarding copy', GitHubPullRequestState.Open)]
                    }
                })
        }),
        SessionHover_QuickChat: defineComponentFixture({
            render: (ctx) => renderSessionHover(ctx, { title: '', isQuickChat: true })
        }),
        // Picked up from another application, so the hover closes by naming where
        // the session came from.
        SessionHover_ExternalSession: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Fix authentication redirect loop',
                    workspace: { root: '/home/user/projects/vscode', branch: 'main' },
                    isExternal: true,
                    application: 'copilot-cli'
                })
        }),
        SessionHover_CreatedInApplication: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Fix authentication redirect loop',
                    workspace: { root: '/home/user/projects/vscode', branch: 'main' },
                    application: 'copilot-cli'
                })
        }),
        SessionHover_LongValues: defineComponentFixture({
            render: (ctx) =>
                renderSessionHover(ctx, {
                    title: 'Investigate why the sessions list hover truncates its workspace path on narrow layouts',
                    workspace: {
                        root: '/home/user/projects/an-extremely-long-workspace-directory-name-that-has-to-wrap',
                        worktree:
                            '/home/user/projects/an-extremely-long-workspace-directory-name-that-has-to-wrap.worktrees/investigate-hover-truncation',
                        branch: 'investigate/hover-truncation-on-narrow-layouts',
                        pullRequests: [
                            pullRequest(
                                241533,
                                'Investigate why the sessions list hover truncates its workspace path on narrow layouts',
                                GitHubPullRequestState.Open
                            )
                        ]
                    },
                    changes: [{ insertions: 1204, deletions: 863 }]
                })
        }),
        // What a thinner data source produces: the editor window resolves a chat
        // session item, which carries no worktree, pull requests or provider labels.
        SessionHover_EditorWindowDataSource: defineComponentFixture({
            render: (ctx) =>
                renderHoverData(ctx, {
                    title: 'Fix authentication redirect loop',
                    location: {
                        workspace: '/home/user/projects/vscode',
                        branch: 'fix-auth-redirect',
                        changes: { files: 2, insertions: 132, deletions: 18 }
                    }
                })
        }),
        // The narrowest case the widget must still look right in: a title only.
        SessionHover_TitleOnly: defineComponentFixture({
            render: (ctx) => renderHoverData(ctx, { title: 'Fix authentication redirect loop' })
        })
    }
);
