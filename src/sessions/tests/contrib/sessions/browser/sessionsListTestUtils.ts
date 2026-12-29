/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import {
    constObservable,
    IObservable,
    IReader,
    ISettableObservable,
    observableValue
} from '@vswork/core/common/observable.js';
import { basename, isEqual } from '@vswork/core/common/resources.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { AppearanceCustomizationSettings } from '@vswork/workbench/browser/appearanceCustomization/appearanceCustomizationModel.js';
import { IChatService } from '@vswork/workbench/contrib/chat/common/chatService/chatService.js';
import { IChatSessionItemArchiveState } from '@vswork/workbench/contrib/chat/common/chatSessionsService.js';
import { IChatSessionAttentionService } from '@vswork/workbench/contrib/chat/common/sessionObserver/chatSessionObserver.js';
import { IVoicePlaybackService } from '@vswork/workbench/contrib/chat/common/voicePlaybackService.js';
import { ICustomViewService } from '@vswork/workbench/contrib/sessions/browser/customView.js';
import { DefaultSessionsListPresentation } from '@vswork/workbench/contrib/sessions/browser/defaultSessionsListPresentation.js';
import { IPinnedCanvasService } from '@vswork/workbench/contrib/sessions/browser/pinnedCanvases.js';
import {
    ISessionAgentMergeService,
    SessionAgentMergeService
} from '@vswork/workbench/contrib/sessions/browser/sessionAgentMerge.js';
import {
    IDeletedSessionGroups,
    ISessionGroup,
    ISessionGroupAppearance,
    ISessionGroupPlacement,
    ISessionGroupsChangeEvent,
    ISessionGroupsService,
    SessionGroupTree
} from '@vswork/workbench/contrib/sessions/browser/sessionGroupsService.js';
import {
    ISessionListModelChangeEvent,
    ISessionsListModelService,
    SessionListModelChangeKind,
    SessionSortEntry,
    SessionSortMode
} from '@vswork/workbench/contrib/sessions/browser/sessionsListModelService.js';
import { ISessionsListPresentation } from '@vswork/workbench/contrib/sessions/browser/sessionsListPresentation.js';
import {
    ISessionsListUndoService,
    SessionsListUndoService
} from '@vswork/workbench/contrib/sessions/browser/sessionsListUndoService.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { ISideChatPlacementService } from '@vswork/workbench/contrib/sessions/browser/sideChatPlacement.js';
import { IAgentHostFilterService } from '@vswork/workbench/contrib/sessions/common/agentHostFilter.js';
import { ISessionAttentionService } from '@vswork/workbench/contrib/sessions/common/sessionAttentionService.js';
import {
    ISessionComparison,
    ISessionComparisonService
} from '@vswork/workbench/contrib/sessions/common/sessionComparison.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { IDeleteChatOptions } from '@vswork/workbench/contrib/sessions/common/sessionsProvider.js';
import { IWorkbenchAssignmentService } from '@vswork/workbench/services/assignment/common/assignmentService.js';
import { ISessionSectionOrderService } from '@vswork/workbench/services/sessions/browser/sessionSectionOrderService.js';
import {
    IChat,
    ISession,
    ISessionCapabilities,
    ISessionChangesSummary,
    SessionStatus
} from '@vswork/workbench/services/sessions/common/session.js';
import { getSessionApplication } from '@vswork/workbench/services/sessions/common/sessionApplication.js';
import {
    IRecentSessionWorkspace,
    ISessionWorkspacesService
} from '@vswork/workbench/services/sessions/common/sessionWorkspaces.js';
import { workbenchInstantiationService } from '@vswork/workbench/tests/browser/workbenchTestServices.js';
import {
    ITestSessionWithChat,
    stubSessionHostsFromSessionsService,
    stubSessionsService,
    testGridPanes
} from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';
import { TestSessionWorkspacesService } from '@vswork/workbench/tests/contrib/sessions/browser/testSessionWorkspacesService.js';

import { ISessionsWindowUsageService } from '../../../../src/services/sessions/browser/sessionsWindowUsageService.js';

const ITestAgentSessionsService = createDecorator<object>('agentSessions');

export class TestCommandService extends mock<ICommandService>() {
    readonly calls: { readonly commandId: string; readonly args: readonly unknown[] }[] = [];

    override executeCommand<T = unknown>(commandId: string, ...args: unknown[]): Promise<T | undefined> {
        return asPromise(() => {
            this.calls.push({ commandId, args });
            return undefined;
        });
    }
}

export class TestSessionsManagementService extends mock<ISessionsManagementService>() {
    override readonly archivedSessionItems = observableValue<IChatSessionItemArchiveState>(this, {
        available: false,
        state: 'loaded'
    });
    archiveRequests = 0;
    override acquireArchivedSessionItems() {
        this.archiveRequests++;
        return toDisposable(() => this.archiveRequests--);
    }
    override readonly onDidChangeSessions: ISessionsManagementService['onDidChangeSessions'] = Event.None;
    override readonly onDidDeleteSession = Event.None;
    override readonly onDidReplaceSession = Event.None;
    override canMoveChat(_session: ISession, _chat: IChat): boolean {
        return false;
    }
    override canMoveSessionUnder(_session: ISession): boolean {
        return false;
    }
    sessions: ISession[];
    readonly readSessions: ISession[] = [];
    readonly renamed: { readonly session: ISession; readonly title: string }[] = [];
    readonly archived: ISession[] = [];
    readonly cancelled: ISession[] = [];
    readonly imported: ISession[] = [];
    readonly deleted: ISession[] = [];
    readonly renamedChats: { readonly session: ISession; readonly chatResource: URI; readonly title: string }[] = [];
    readonly deletedChats: { readonly session: ISession; readonly chatResource: URI }[] = [];
    readonly deleteChatOptions: (IDeleteChatOptions | undefined)[] = [];
    renameError: Error | undefined;
    renameChatError: Error | undefined;
    /** Optional side effect for tests that need archiving to update the session, as the real service does. */
    onDidArchive: ((session: ISession) => void) | undefined;

    constructor(sessions: ISession[]) {
        super();
        this.sessions = sessions;
    }

    /** The sessions a provider's listing scope hides, such as of other folders: lookups find them, the listing does not. */
    unlistedSessions: ISession[] = [];

    override getSessions(): ISession[] {
        return this.sessions;
    }

    override getSession(resource: URI): ISession | undefined {
        return [...this.sessions, ...this.unlistedSessions].find(
            (session) => session.resource.toString() === resource.toString()
        );
    }

    override getSessionForChatResource(resource: URI): { session: ISession; chat: IChat } | undefined {
        for (const session of this.sessions) {
            const chat = [...session.chats.get(), session.mainChat.get()].find((chat) =>
                isEqual(chat.resource, resource)
            );
            if (chat) {
                return { session, chat };
            }
        }
        return undefined;
    }

    override markRead(session: ISession): Promise<void> {
        return asPromise(() => {
            this.readSessions.push(session);
        });
    }

    override markAllRead(sessions: readonly ISession[]): Promise<void> {
        return asPromise(() => {
            this.readSessions.push(...sessions);
        });
    }

    override renameSession(session: ISession, title: string): Promise<void> {
        return asPromise(() => {
            this.renamed.push({ session, title });
            if (this.renameError) {
                throw this.renameError;
            }
        });
    }

    override archiveSession(session: ISession): Promise<void> {
        return asPromise(() => {
            this.archived.push(session);
            this.onDidArchive?.(session);
        });
    }

    override archiveSessions(sessions: readonly ISession[]): Promise<readonly PromiseSettledResult<void>[]> {
        return Promise.allSettled(sessions.map((session) => this.archiveSession(session)));
    }

    readonly unarchived: ISession[] = [];

    override unarchiveSession(session: ISession): Promise<void> {
        return asPromise(() => {
            this.unarchived.push(session);
        });
    }

    override cancelCurrentRequest(session: ISession): Promise<void> {
        return asPromise(() => {
            this.cancelled.push(session);
        });
    }

    override importSession(session: ISession): Promise<void> {
        return asPromise(() => {
            this.imported.push(session);
        });
    }

    override deleteSessions(sessions: readonly ISession[]): Promise<void> {
        return asPromise(() => {
            this.deleted.push(...sessions);
        });
    }

    override deleteChat(session: ISession, chatResource: URI, options?: IDeleteChatOptions): Promise<boolean> {
        return asPromise(() => {
            this.deletedChats.push({ session, chatResource });
            this.deleteChatOptions.push(options);
            return true;
        });
    }

    override renameChat(session: ISession, chatResource: URI, title: string): Promise<void> {
        return asPromise(() => {
            this.renamedChats.push({ session, chatResource, title });
            if (this.renameChatError) {
                throw this.renameChatError;
            }
        });
    }
}

export interface ITestSession {
    readonly session: ISession;
    readonly capabilities: ISettableObservable<ISessionCapabilities, void>;
    readonly status: ISettableObservable<SessionStatus, void>;
    readonly isArchived: ISettableObservable<boolean, void>;
    readonly isRead: ISettableObservable<boolean, void>;
    readonly isExternal: ISettableObservable<boolean, void>;
}

export interface ITestSessionOptions {
    readonly resourceId?: string;
    /** Defaults to `test`. */
    readonly providerId?: string;
    readonly harness?: string;
    readonly environment?: string;
    readonly application?: string;
    readonly workspaceLabel?: string;
    /** Defaults to a resource unique to the session. */
    readonly workspaceResource?: URI;
    /** A GitHub repository, as `owner/name`, that the workspace's folder reports through its Git metadata. */
    readonly repository?: string;
    /** The workspace's folders, the default first. */
    readonly folders?: readonly URI[];
    /** The `.code-workspace` file the session was created in. */
    readonly workspaceFile?: URI;
    /** The name of {@link workspaceFile} the session records, as it was when the session was created. Defaults to {@link workspaceLabel}. */
    readonly recordedWorkspaceName?: string;
    readonly status?: SessionStatus;
    readonly isArchived?: boolean;
    readonly isRead?: boolean;
    readonly isQuickChat?: boolean;
    readonly isExternal?: boolean;
    readonly createdAt?: Date;
    /** Defaults to {@link createdAt}. */
    readonly updatedAt?: Date;
    readonly changesSummary?: ISessionChangesSummary;
}

export function createTestSession(title: string, options: ITestSessionOptions = {}): ITestSession {
    const resourceId = options.resourceId ?? title;
    const now = options.createdAt ?? new Date();
    const resource = URI.parse(`test-session://${resourceId}`);
    const capabilities = observableValue<ISessionCapabilities>(`capabilities-${resourceId}`, {
        supportsMultipleChats: false,
        supportsRename: true
    });
    const status = observableValue(`status-${resourceId}`, options.status ?? SessionStatus.Completed);
    const isRead = observableValue(`read-${resourceId}`, options.isRead ?? true);
    const mainChat = new (class extends mock<IChat>() {
        override readonly resource = resource.with({ fragment: 'main' });
        override readonly updatedAt = constObservable(now);
        override readonly status = status;
        override readonly isRead = isRead;
        override readonly description = constObservable(undefined);
        override readonly changes = constObservable([]);
        override readonly changesets = constObservable([]);
        // The main chat works in the session's folders
        override readonly workspace = constObservable(undefined);
    })();
    const isArchived = observableValue(`archived-${resourceId}`, options.isArchived ?? false);
    const isExternal = observableValue(`external-${resourceId}`, options.isExternal ?? false);
    const workspaceLabel = options.workspaceLabel ?? 'Workspace';
    const workspaceUri = options.workspaceResource ?? URI.parse(`test-workspace://${resourceId}`);
    const [repositoryOwner, repositoryName] = options.repository?.split('/') ?? [];
    const isQuickChat = options.isQuickChat ?? false;
    const session: ISession = {
        sessionId: resourceId,
        resource,
        providerId: options.providerId ?? 'test',
        sessionType: 'test',
        harness: options.harness ?? 'copilot',
        environment: options.environment ?? 'local',
        application: constObservable(getSessionApplication(options.application ?? 'vscode')),
        icon: Codicon.account,
        createdAt: now,
        workspace: constObservable(
            isQuickChat
                ? undefined
                : {
                      uri: workspaceUri,
                      label: workspaceLabel,
                      icon: Codicon.folder,
                      folders: options.repository
                          ? [
                                {
                                    root: workspaceUri,
                                    workingDirectory: workspaceUri,
                                    name: workspaceLabel,
                                    description: undefined,
                                    gitRepository: {
                                        uri: workspaceUri,
                                        workTreeUri: undefined,
                                        baseBranchName: undefined,
                                        gitHubInfo: constObservable({ owner: repositoryOwner, repo: repositoryName })
                                    }
                                }
                            ]
                          : (options.folders?.map((root) => ({
                                root,
                                workingDirectory: root,
                                name: basename(root),
                                description: undefined
                            })) ?? []),
                      // The name and folders a session records are as the workspace file had them when it was created
                      workspaceConfig: options.workspaceFile
                          ? {
                                uri: options.workspaceFile,
                                name: options.recordedWorkspaceName ?? workspaceLabel,
                                folders: options.folders ?? [workspaceUri]
                            }
                          : undefined,
                      requiresWorkspaceTrust: false,
                      isVirtualWorkspace: false
                  }
        ),
        isQuickChat: constObservable(isQuickChat),
        title: constObservable(title),
        updatedAt: constObservable(options.updatedAt ?? now),
        status,
        changesSummary: constObservable(options.changesSummary),
        modelId: constObservable(undefined),
        mode: constObservable(undefined),
        loading: constObservable(false),
        isArchived,
        isRead,
        isExternal,
        description: constObservable(undefined),
        lastTurnEnd: constObservable(undefined),
        chats: constObservable<readonly IChat[]>([]),
        mainChat: constObservable(mainChat),
        capabilities
    };
    return { session, capabilities, status, isArchived, isRead, isExternal };
}

export function createSession(title: string, resourceId: string = title): ITestSession {
    return createTestSession(title, { resourceId });
}

export interface IListHarness {
    readonly store: DisposableStore;
    readonly instantiationService: TestInstantiationService;
    readonly managementService: TestSessionsManagementService;
    readonly commandService: TestCommandService;
    readonly workspacesService: TestSessionWorkspacesService;
    readonly deletedGroupIds: string[];
    readonly cancelledComparisonIds: string[];
    readonly archivedComparisonIds: string[];
    readonly addedToGroups: Array<{ readonly groupId: string; readonly sessionIds: readonly string[] }>;
    /** Session ids passed to `removeFromGroup`, in call order. */
    readonly removedFromGroups: string[];
    /** Groups created through the groups service, in call order. */
    readonly createdGroups: Array<{
        readonly name: string;
        readonly sessionIds: readonly string[];
        readonly parentId: string | undefined;
    }>;
    /** Groups nested in another group, or made top-level (`parentId: undefined`), with where they land among the new parent's subgroups, in call order. */
    readonly movedGroups: Array<{
        readonly groupId: string;
        readonly parentId: string | undefined;
        readonly placement: ISessionGroupPlacement | undefined;
    }>;
    readonly movedSections: Array<{
        readonly sectionId: string;
        readonly parentId: string | undefined;
        readonly placement: ISessionGroupPlacement | undefined;
    }>;
    /** Pin state changes applied through the sessions list model service. */
    readonly pinChanges: Array<{ readonly sessionId: string; readonly pinned: boolean }>;
    /** Manual sort-key changes applied through the sessions list model service. */
    readonly sortChanges: ISortChangeRecord[];
    readonly sectionReorders: Array<{
        readonly visibleOrder: readonly string[];
        readonly draggedId: string;
        readonly targetId: string;
        readonly position: 'before' | 'after';
        readonly promoteId: string | undefined;
    }>;
    createContainer(width?: number, height?: number): HTMLElement;
}

/** A recorded manual reorder applied through the sessions list model service. */
export interface ISortChangeRecord {
    readonly set: ReadonlyMap<string, number>;
    readonly clear: readonly string[];
}

export interface IListHarnessOptions {
    readonly groups?: readonly ISessionGroup[];
    readonly memberships?: ReadonlyMap<string, string>;
    readonly sectionMemberships?: ReadonlyMap<string, string>;
    readonly sectionAppearances?: ReadonlyMap<string, ISessionGroupAppearance>;
    /** The Agents window's workspaces, which Group by Workspace lists while it separates groups and workspaces. */
    readonly workspaces?: readonly IRecentSessionWorkspace[];
    readonly pinnedSessionIds?: ReadonlySet<string>;
    /** Pinned group (`group:<id>`) and grouping-section headers. The harness updates them as the real service does. */
    readonly pinnedSectionIds?: readonly string[];
    /** Automation sessions shown in the Sessions list. The harness updates the set as the real service does. */
    readonly shownAutomationSessionIds?: ReadonlySet<string>;
    /** Sessions left out of the Sessions list while their canvas is in the sidebar. */
    readonly hiddenCanvasSessionIds?: ReadonlySet<string>;
    /** Apply sort changes and fire change events, as the real service does. */
    readonly liveListModel?: boolean;
    /** Apply pin and unpin changes and fire change events, as the real service does. */
    readonly livePins?: boolean;
    /** The active session, whose open chat the list selects. */
    readonly activeSession?: IObservable<ITestSessionWithChat | undefined>;
    readonly liveGroups?: boolean;
    readonly comparisons?: readonly ISessionComparison[];
    /** Custom groups the user capped with "Show less" in an earlier window; groups otherwise list every session. */
    readonly cappedGroupIds?: readonly string[];
}

type ConfigureListHarness = (instantiationService: TestInstantiationService) => void;

export function createListHarness(
    disposables: Pick<DisposableStore, 'add'>,
    sessions: ISession[],
    optionsOrConfigure: IListHarnessOptions | ConfigureListHarness = {}
): IListHarness {
    const store = disposables.add(new DisposableStore());
    const instantiationService = workbenchInstantiationService(undefined, store);
    // The list offers the Appearance flyout by default; tests of the separate icon and color items turn it off
    void (instantiationService.get(IConfigurationService) as TestConfigurationService).setUserConfiguration(
        AppearanceCustomizationSettings.ENABLED,
        true
    );
    // Created on first use, from the session providers stubbed by then
    instantiationService.set(
        ISessionAgentMergeService,
        new SyncDescriptor(SessionAgentMergeService) as unknown as ISessionAgentMergeService
    );
    const managementService = new TestSessionsManagementService(sessions);
    const commandService = new TestCommandService();
    const configure = typeof optionsOrConfigure === 'function' ? optionsOrConfigure : undefined;
    const options: IListHarnessOptions = typeof optionsOrConfigure === 'function' ? {} : optionsOrConfigure;
    const groups = [...(options.groups ?? [])];
    const memberships = options.memberships ?? new Map<string, string>();
    const sectionMemberships = options.sectionMemberships ?? new Map<string, string>();
    const pinnedSessionIds = options.pinnedSessionIds ?? new Set();
    const livePinnedSessionIds = new Set<string>();
    const pinnedSectionIds = observableValue<readonly string[]>('pinnedSectionIds', options.pinnedSectionIds ?? []);
    const liveUnpinnedSessionIds = new Set<string>();
    const shownAutomationSessionIds = new Set(options.shownAutomationSessionIds);
    const hiddenCanvasSessionIds = options.hiddenCanvasSessionIds ?? new Set();
    const provisionallyHiddenSessionIds = new Map<string, number>();
    const comparisons = options.comparisons ?? [];
    const deletedGroupIds: string[] = [];
    const cancelledComparisonIds: string[] = [];
    const archivedComparisonIds: string[] = [];
    const addedToGroups: Array<{ readonly groupId: string; readonly sessionIds: readonly string[] }> = [];
    const removedFromGroups: string[] = [];
    const createdGroups: IListHarness['createdGroups'] = [];
    const movedGroups: IListHarness['movedGroups'] = [];
    const movedSections: IListHarness['movedSections'] = [];
    const pinChanges: IListHarness['pinChanges'] = [];
    const sortChanges: ISortChangeRecord[] = [];
    const sortOverrides = new Map<SessionSortMode, Map<string, number>>();
    const getNaturalSortKey = (session: SessionSortEntry, mode: SessionSortMode) =>
        mode === 'created' ? session.createdAt.getTime() : session.updatedAt.get().getTime();
    const onDidChangeListModel = store.add(new Emitter<ISessionListModelChangeEvent>());
    const sectionReorders: IListHarness['sectionReorders'] = [];

    instantiationService.stub(ISessionsManagementService, managementService);
    instantiationService.stub(
        ISessionsListPresentation,
        new DefaultSessionsListPresentation(new (class extends mock<IPinnedCanvasService>() {})())
    );
    instantiationService.stub(ISideChatPlacementService, {
        _serviceBrand: undefined,
        inSidePane: constObservable(false)
    });
    // No Sessions view presents its notice, so changes complete right away, as in a window without one.
    instantiationService.stub(
        ISessionsListUndoService,
        store.add(instantiationService.createInstance(SessionsListUndoService))
    );
    instantiationService.stub(ICommandService, commandService);
    stubSessionsService(
        instantiationService,
        new (class extends mock<ISessionsService>() {
            readonly gridShown = constObservable<readonly (ITestSessionWithChat | undefined)[]>([]);
            override readonly slotPanes = testGridPanes(this.gridShown);
            readonly activeSession =
                options.activeSession ?? constObservable<ITestSessionWithChat | undefined>(undefined);
        })()
    );
    instantiationService.stub(
        ISessionsListModelService,
        new (class extends mock<ISessionsListModelService>() {
            override readonly onDidChange = onDidChangeListModel.event;
            override readonly highPrioritySessionIds = constObservable(new Set<string>());
            override readonly pinnedSectionIds = pinnedSectionIds;
            override pinSection(sectionId: string): void {
                if (!pinnedSectionIds.get().includes(sectionId)) {
                    pinnedSectionIds.set([...pinnedSectionIds.get(), sectionId], undefined);
                }
            }
            override unpinSection(sectionId: string): void {
                pinnedSectionIds.set(
                    pinnedSectionIds.get().filter((id) => id !== sectionId),
                    undefined
                );
            }
            override isSessionPinned(session: ISession): boolean {
                return (
                    !liveUnpinnedSessionIds.has(session.sessionId) &&
                    (pinnedSessionIds.has(session.sessionId) || livePinnedSessionIds.has(session.sessionId))
                );
            }
            override pinSession(session: ISession): void {
                pinChanges.push({ sessionId: session.sessionId, pinned: true });
                if (options.livePins) {
                    livePinnedSessionIds.add(session.sessionId);
                    liveUnpinnedSessionIds.delete(session.sessionId);
                    onDidChangeListModel.fire({
                        changes: [{ sessionId: session.sessionId, kind: SessionListModelChangeKind.Pinned }]
                    });
                }
            }
            override unpinSession(session: ISession): void {
                this.unpinSessions([session]);
            }
            override unpinSessions(sessions: ISession[]): void {
                const unpinned = sessions.filter((session) => this.isSessionPinned(session));
                for (const session of unpinned) {
                    pinChanges.push({ sessionId: session.sessionId, pinned: false });
                }
                if (options.livePins && unpinned.length > 0) {
                    for (const session of unpinned) {
                        livePinnedSessionIds.delete(session.sessionId);
                        liveUnpinnedSessionIds.add(session.sessionId);
                    }
                    onDidChangeListModel.fire({
                        changes: unpinned.map((session) => ({
                            sessionId: session.sessionId,
                            kind: SessionListModelChangeKind.Pinned
                        }))
                    });
                }
            }
            override migrateLegacyReadState(): void {}
            override isSessionListed(session: ISession, reader?: IReader): boolean {
                return (
                    !provisionallyHiddenSessionIds.has(session.sessionId) &&
                    (session.isAutomation?.read(reader)
                        ? shownAutomationSessionIds.has(session.sessionId)
                        : !hiddenCanvasSessionIds.has(session.sessionId))
                );
            }
            override hideSessionsProvisionally(sessions: readonly ISession[]): IDisposable {
                const update = (delta: number) => {
                    for (const { sessionId } of sessions) {
                        const holds = (provisionallyHiddenSessionIds.get(sessionId) ?? 0) + delta;
                        if (holds > 0) {
                            provisionallyHiddenSessionIds.set(sessionId, holds);
                        } else {
                            provisionallyHiddenSessionIds.delete(sessionId);
                        }
                    }
                    onDidChangeListModel.fire({
                        changes: sessions.map((session) => ({
                            sessionId: session.sessionId,
                            kind: SessionListModelChangeKind.ProvisionallyHidden
                        }))
                    });
                };
                update(1);
                return toDisposable(() => update(-1));
            }
            override showAutomationSessions(sessions: readonly ISession[]): void {
                this.setAutomationSessionsShown(sessions, true);
            }
            override hideAutomationSessions(sessions: readonly ISession[]): () => void {
                this.setAutomationSessionsShown(sessions, false);
                return () => this.setAutomationSessionsShown(sessions, true);
            }
            private setAutomationSessionsShown(sessions: readonly ISession[], shown: boolean): void {
                for (const session of sessions) {
                    if (shown) {
                        shownAutomationSessionIds.add(session.sessionId);
                    } else {
                        shownAutomationSessionIds.delete(session.sessionId);
                    }
                }
                onDidChangeListModel.fire({
                    changes: sessions.map((session) => ({
                        sessionId: session.sessionId,
                        kind: SessionListModelChangeKind.AutomationListing
                    }))
                });
            }
            override getSortKey(session: SessionSortEntry, mode: SessionSortMode): number {
                return sortOverrides.get(mode)?.get(session.sessionId) ?? getNaturalSortKey(session, mode);
            }
            override getNaturalSortKey(session: SessionSortEntry, mode: SessionSortMode): number {
                return getNaturalSortKey(session, mode);
            }
            override applySortChanges(
                mode: SessionSortMode,
                set: ReadonlyMap<string, number>,
                clear: Iterable<string>
            ): void {
                const cleared = [...clear];
                sortChanges.push({ set: new Map(set), clear: cleared });
                if (!options.liveListModel) {
                    return;
                }
                const overrides = sortOverrides.get(mode) ?? new Map<string, number>();
                sortOverrides.set(mode, overrides);
                for (const sessionId of cleared) {
                    overrides.delete(sessionId);
                }
                for (const [sessionId, key] of set) {
                    overrides.set(sessionId, key);
                }
                onDidChangeListModel.fire({
                    changes: [...set.keys(), ...cleared].map((sessionId) => ({
                        sessionId,
                        kind: SessionListModelChangeKind.Sort
                    }))
                });
            }
            override getStatusIcon(
                status: SessionStatus,
                _isRead: boolean,
                isArchived: boolean,
                completedStateIcon?: ThemeIcon
            ) {
                return status === SessionStatus.Error
                    ? Codicon.error
                    : isArchived
                      ? Codicon.passFilled
                      : (completedStateIcon ?? Codicon.circleSmallFilled);
            }
        })()
    );
    const workspacesService = new TestSessionWorkspacesService(options.workspaces);
    instantiationService.stub(ISessionWorkspacesService, workspacesService);
    const appearanceChanges = store.add(new Emitter<ISessionGroupsChangeEvent>());
    const sectionAppearances = new Map(options.sectionAppearances);
    instantiationService.stub(
        ISessionGroupsService,
        new (class extends mock<ISessionGroupsService>() {
            override readonly onDidChange = appearanceChanges.event;
            override getSectionAppearance(sectionId: string) {
                return sectionAppearances.get(sectionId);
            }
            override setSectionIcon(sectionId: string, icon: string | undefined) {
                this.setSectionAppearance(sectionId, { icon });
            }
            override setSectionColor(sectionId: string, color: string | undefined) {
                this.setSectionAppearance(sectionId, { color });
            }
            override setSectionAppearance(sectionId: string, patch: ISessionGroupAppearance): void {
                const previous = sectionAppearances.get(sectionId);
                const appearance = { ...previous, ...patch };
                if (previous?.icon === appearance.icon && previous?.color === appearance.color) {
                    return;
                }
                if (appearance.icon === undefined && appearance.color === undefined) {
                    sectionAppearances.delete(sectionId);
                } else {
                    sectionAppearances.set(sectionId, appearance);
                }
                appearanceChanges.fire({ groupsChanged: false, membershipChanged: new Set() });
            }
            override getGroups() {
                return [...groups];
            }
            override setGroupColor(groupId: string, color: string | undefined): void {
                this.setGroupAppearance(groupId, { color });
            }
            override setGroupAppearance(groupId: string, patch: ISessionGroupAppearance): void {
                const index = groups.findIndex((group) => group.id === groupId);
                if (index < 0) {
                    throw new Error(`Unknown test group: ${groupId}`);
                }
                groups[index] = { ...groups[index], ...patch };
                appearanceChanges.fire({ groupsChanged: true, membershipChanged: new Set() });
            }
            override getTree() {
                return new SessionGroupTree(groups);
            }
            override getGroup(groupId: string) {
                return groups.find((group) => group.id === groupId);
            }
            override getGroupOfSession(sessionId: string) {
                return memberships.get(sessionId);
            }
            override getGroupOfSection(sectionId: string) {
                return sectionMemberships.get(sectionId);
            }
            override getSectionIdsInGroup(groupId: string) {
                return [...sectionMemberships]
                    .filter(([, parentId]) => parentId === groupId)
                    .map(([sectionId]) => sectionId);
            }
            override getChildIds(groupId: string) {
                return [
                    ...this.getTree()
                        .getSubgroups(groupId)
                        .map((group) => group.id),
                    ...this.getSectionIdsInGroup(groupId)
                ];
            }
            override getSessionIdsInGroup(groupId: string) {
                return [...memberships]
                    .filter(([, memberGroupId]) => memberGroupId === groupId)
                    .map(([sessionId]) => sessionId);
            }
            override deleteGroup(groupId: string): IDeletedSessionGroups | undefined {
                deletedGroupIds.push(groupId);
                return undefined;
            }
            override createGroup(
                name: string,
                memberSessionIds: Iterable<string> = [],
                parentId?: string
            ): ISessionGroup {
                createdGroups.push({ name, sessionIds: [...memberSessionIds], parentId });
                return { id: `created-${createdGroups.length}`, name, createdAt: Date.now() };
            }
            override moveGroup(
                groupId: string,
                parentId: string | undefined,
                placement?: ISessionGroupPlacement
            ): void {
                movedGroups.push({ groupId, parentId, placement });
                if (options.liveGroups) {
                    const index = groups.findIndex((group) => group.id === groupId);
                    groups[index] = { ...groups[index], parentId };
                    appearanceChanges.fire({ groupsChanged: true, membershipChanged: new Set() });
                }
            }
            override moveSection(
                sectionId: string,
                parentId: string | undefined,
                placement?: ISessionGroupPlacement
            ): void {
                movedSections.push({ sectionId, parentId, placement });
            }
            override addToGroup(sessionId: string, groupId: string): void;
            override addToGroup(sessionIds: Iterable<string>, groupId: string): void;
            override addToGroup(sessionIds: string | Iterable<string>, groupId: string): void {
                addedToGroups.push({
                    groupId,
                    sessionIds: typeof sessionIds === 'string' ? [sessionIds] : [...sessionIds]
                });
            }
            override removeFromGroup(sessionId: string): void {
                removedFromGroups.push(sessionId);
            }
        })()
    );
    instantiationService.stub(
        ISessionComparisonService,
        new (class extends mock<ISessionComparisonService>() {
            override readonly comparisons = constObservable(comparisons);
            override getComparison(comparisonId: string) {
                return comparisons.find((comparison) => comparison.id === comparisonId);
            }
            override getComparisonForSession(resource: URI) {
                return comparisons.find((comparison) =>
                    comparison.participants.some(
                        (participant) => participant.sessionResource?.toString() === resource.toString()
                    )
                );
            }
            override cancelComparison(comparisonId: string): void {
                cancelledComparisonIds.push(comparisonId);
            }
            override canRetryJudge(): boolean {
                return false;
            }
            override archiveComparison(comparisonId: string): void {
                archivedComparisonIds.push(comparisonId);
            }
        })()
    );
    instantiationService.stub(
        ISessionSectionOrderService,
        new (class extends mock<ISessionSectionOrderService>() {
            override readonly onDidChange = Event.None;
            override resolveOrder(ids: readonly string[]) {
                return [...ids];
            }
            override isPromoted() {
                return false;
            }
            override retain(): void {}
            override reorder(
                visibleOrder: readonly string[],
                draggedId: string,
                targetId: string,
                position: 'before' | 'after',
                promoteId?: string
            ): void {
                sectionReorders.push({ visibleOrder: [...visibleOrder], draggedId, targetId, position, promoteId });
            }
        })()
    );
    instantiationService.stub(
        IAgentHostFilterService,
        new (class extends mock<IAgentHostFilterService>() {
            override readonly onDidChange = Event.None;
            override readonly selectedHostId = undefined;
            override readonly selectedHost = undefined;
        })()
    );
    instantiationService.stub(
        ICustomViewService,
        new (class extends mock<ICustomViewService>() {
            override readonly activeCustomView = constObservable(undefined);
            override hideCustomView(): void {}
        })()
    );
    instantiationService.stub(
        IWorkbenchAssignmentService,
        new (class extends mock<IWorkbenchAssignmentService>() {
            override readonly onDidRefetchAssignments = Event.None;
            override getTreatment<T extends string | number | boolean>(): Promise<T | undefined> {
                return Promise.resolve(undefined);
            }
        })()
    );
    instantiationService.stub(
        ISessionsProvidersService,
        new (class extends mock<ISessionsProvidersService>() {
            override readonly onDidChangeProviders = Event.None;
            override getProviders() {
                return [];
            }
            override getProvider() {
                return undefined;
            }
        })()
    );
    instantiationService.stub(
        ISessionAttentionService,
        new (class extends mock<ISessionAttentionService>() {
            override readonly sessionAttention = constObservable(new Map());
            override acquireSessionAttention() {
                return toDisposable(() => {});
            }
        })()
    );
    instantiationService.stub(
        ISessionsWindowUsageService,
        new (class extends mock<ISessionsWindowUsageService>() {
            override readonly hadPriorWindowOpen = true;
            override readonly windowOpenCount = 2;
        })()
    );
    instantiationService.stub(
        IChatSessionAttentionService,
        new (class extends mock<IChatSessionAttentionService>() {
            override readonly onDidChangeAttention = Event.None;
            override getAttention() {
                return undefined;
            }
        })()
    );
    instantiationService.stub(
        IVoicePlaybackService,
        new (class extends mock<IVoicePlaybackService>() {
            override readonly pendingResponseVersion = constObservable(0);
            override hasPendingResponse() {
                return false;
            }
        })()
    );
    instantiationService.stub(ITestAgentSessionsService, {
        model: { observeSession: () => constObservable(undefined) }
    });
    instantiationService.stub(
        IChatService,
        new (class extends mock<IChatService>() {
            override readonly chatModels = constObservable([]);
            override readonly onDidAcceptRequest = Event.None;
            override readonly onDidPerformUserAction = Event.None;
        })()
    );
    if (options.cappedGroupIds?.length) {
        const state = Object.fromEntries(options.cappedGroupIds.map((groupId) => [`group:${groupId}`, false]));
        instantiationService
            .get(IStorageService)
            .store(
                'sessionsListControl.sessionGroupExpansionState',
                JSON.stringify(state),
                StorageScope.PROFILE,
                StorageTarget.USER
            );
    }
    configure?.(instantiationService);
    stubSessionHostsFromSessionsService(instantiationService);

    const createContainer = (width = 400, height = 300) => {
        const container = mainWindow.document.createElement('div');
        container.style.width = `${width}px`;
        container.style.height = `${height}px`;
        mainWindow.document.body.appendChild(container);
        store.add({ dispose: () => container.remove() });
        return container;
    };

    return {
        store,
        instantiationService,
        managementService,
        commandService,
        workspacesService,
        deletedGroupIds,
        cancelledComparisonIds,
        archivedComparisonIds,
        addedToGroups,
        removedFromGroups,
        createdGroups,
        movedGroups,
        movedSections,
        pinChanges,
        sortChanges,
        sectionReorders,
        createContainer
    };
}
