/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise, AsyncIterableObject } from '@vswork/core/common/async.js';
import { VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import {
    ICopilotTokenInfo,
    IDefaultAccount,
    IDefaultAccountAuthenticationProvider,
    IPolicyData
} from '@vswork/core/common/defaultAccount.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, IObservable, observableValue } from '@vswork/core/common/observable.js';
import { isEqual } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import {
    IDefaultAccountService,
    MANAGED_SETTINGS_FRESHNESS_NOT_REQUIRED
} from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { HTMLFileSystemProvider } from '@vswork/platform/files/browser/htmlFileSystemProvider.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { getSingletonServiceDescriptors } from '@vswork/platform/instantiation/common/extensions.js';
import { ServiceCollection } from '@vswork/platform/instantiation/common/serviceCollection.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IWorkbench, IWorkbenchConstructionOptions } from '@vswork/workbench/browser/web.api.js';
import { IBrowserMainWorkbench } from '@vswork/workbench/browser/web.main.js';
import { IChatSessionFileChange } from '@vswork/workbench/common/chatSessionFileChange.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { IChatProgress, IChatService } from '@vswork/workbench/contrib/chat/common/chatService/chatService.js';
import {
    ChatSessionStatus,
    IChatSessionHistoryItem,
    IChatSessionItem,
    IChatSessionItemsDelta,
    IChatSessionProviderOptionItem,
    IChatSessionsService
} from '@vswork/workbench/contrib/chat/common/chatSessionsService.js';
import { ChatAgentLocation, ChatModeKind } from '@vswork/workbench/contrib/chat/common/constants.js';
import {
    ILanguageModelChatMetadata,
    ILanguageModelsService
} from '@vswork/workbench/contrib/chat/common/languageModels.js';
import {
    IChatAgentData,
    IChatAgentImplementation,
    IChatAgentService
} from '@vswork/workbench/contrib/chat/common/participants/chatAgents.js';
import { IGitExtensionDelegate, IGitRepository, IGitService } from '@vswork/workbench/contrib/git/common/gitService.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { IAgentHostFilterService } from '@vswork/workbench/contrib/sessions/common/agentHostFilter.js';
import { ISessionChangeEvent, ISessionsProvider } from '@vswork/workbench/contrib/sessions/common/sessionsProvider.js';
import {
    ChatEntitlement,
    IChatEntitlementService,
    IChatSentiment
} from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import {
    ChatInteractivity,
    IChat,
    ISession,
    ISessionWorkspace,
    SESSION_CHANGES_CHANGESET_ID,
    SessionStatus,
    SessionTypeAuthRequirement
} from '@vswork/workbench/services/sessions/common/session.js';

import { SessionsBrowserMain } from '../src/browser/web.main.js';
import type { SessionsWorkbenchFactory } from '../src/browser/workbenchFactory.js';

/**
 * Mock files pre-seeded in the in-memory file system. These match the
 * paths in EXISTING_MOCK_FILES and are used by the ChatEditingService
 * to compute before/after diffs.
 */
const MOCK_FS_FILES: Record<string, string> = {
    '/mock-repo/src/index.ts': 'export function main() {\n\tconsole.log("Hello from mock repo");\n}\n',
    '/mock-repo/src/utils.ts': 'export function add(a: number, b: number): number {\n\treturn a + b;\n}\n',
    '/mock-repo/package.json': '{\n\t"name": "mock-repo",\n\t"version": "1.0.0"\n}\n',
    '/mock-repo/README.md': '# Mock Repository\n\nThis is a mock repository for E2E testing.\n'
};

/**
 * Register the mock-fs:// file system provider directly in the workbench
 * so it is available immediately at startup — before any service
 * (SnippetsService, PromptFilesLocator, MCP, etc.) tries to resolve
 * files inside the workspace folder.
 */
function registerMockFileSystemProvider(serviceCollection: ServiceCollection): void {
    const fileService = serviceCollection.get(IFileService) as IFileService;
    const provider = new InMemoryFileSystemProvider();
    fileService.registerProvider('mock-fs', provider);

    // Pre-populate the files so ChatEditingService can read originals for diffs
    for (const [filePath, content] of Object.entries(MOCK_FS_FILES)) {
        const uri = URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: filePath });
        Promise.resolve(fileService.writeFile(uri, VSBuffer.fromString(content))).catch(onUnexpectedError);
    }
    console.log('[Sessions Web Test] Registered mock-fs:// provider with pre-seeded files');
}

const MOCK_ACCOUNT: IDefaultAccount = {
    authenticationProvider: { id: 'github', name: 'GitHub (Mock)', enterprise: false },
    accountName: 'e2e-test-user',
    sessionId: 'mock-session-1',
    enterprise: false
};

/**
 * Mock implementation of IChatEntitlementService that makes the Sessions
 * window think the user is signed in with a Free Copilot plan.
 */
class MockChatEntitlementService implements IChatEntitlementService {
    declare readonly _serviceBrand: undefined;

    readonly onDidChangeEntitlement = Event.None;
    readonly onDidChangeQuotaExceeded = Event.None;
    readonly onDidChangeQuotaRemaining = Event.None;
    readonly onDidChangeUsageBasedBilling = Event.None;
    readonly onDidChangeSentiment = Event.None;
    readonly onDidChangeAnonymous = Event.None;

    readonly entitlement = ChatEntitlement.Free;
    readonly entitlementObs: IObservable<ChatEntitlement> = observableValue('entitlement', ChatEntitlement.Free);

    readonly clientByokEnabled = false;
    readonly hasByokModels = false;
    readonly organisations: string[] | undefined = undefined;
    readonly isInternal = false;
    readonly sku = 'free';
    readonly copilotTrackingId = 'mock-tracking-id';

    readonly quotas = {};

    readonly sentiment: IChatSentiment = { completed: true, registered: true };
    readonly sentimentObs: IObservable<IChatSentiment> = observableValue('sentiment', {
        completed: true,
        registered: true
    });

    readonly anonymous = false;
    readonly anonymousObs: IObservable<boolean> = observableValue('anonymous', false);

    acceptQuotas(): void {}
    clearQuotas(): void {}
    markAnonymousRateLimited(): void {}
    markSetupCompleted(): void {}
    setForceHidden(_hidden: boolean): void {}
    async update(_token: CancellationToken): Promise<void> {}
}

/**
 * Mock implementation of IDefaultAccountService that returns a fake
 * signed-in account so the "Sign In" button in the sidebar is hidden.
 */
class MockDefaultAccountService implements IDefaultAccountService {
    declare readonly _serviceBrand: undefined;

    readonly onDidChangeDefaultAccount = Event.None;
    readonly onDidChangePolicyData = Event.None;
    readonly policyData: IPolicyData | null = null;
    readonly currentDefaultAccount: IDefaultAccount | null = MOCK_ACCOUNT;
    readonly copilotTokenInfo: ICopilotTokenInfo | null = null;
    readonly onDidChangeCopilotTokenInfo = Event.None;
    readonly managedSettingsFetchStatus: null = null;
    readonly managedSettingsFetchedAt: null = null;
    readonly managedSettingsRawResponse: unknown = null;
    readonly managedSettingsCompatibilityError = null;
    readonly onDidChangeManagedSettingsCompatibilityError = Event.None;
    readonly managedSettingsFreshness = MANAGED_SETTINGS_FRESHNESS_NOT_REQUIRED;
    readonly onDidChangeManagedSettingsFreshness = Event.None;

    getDefaultAccount(): Promise<IDefaultAccount | null> {
        return Promise.resolve(MOCK_ACCOUNT);
    }
    getDefaultAccountAuthenticationProvider(): IDefaultAccountAuthenticationProvider {
        return MOCK_ACCOUNT.authenticationProvider;
    }
    resolveGitHubUrl(path: string): string {
        return `https://github.com/${path}`;
    }
    setDefaultAccountProvider(): void {}
    refresh(): Promise<IDefaultAccount | null> {
        return Promise.resolve(MOCK_ACCOUNT);
    }
    signIn(): Promise<IDefaultAccount | null> {
        return Promise.resolve(MOCK_ACCOUNT);
    }
    async signOut(): Promise<void> {}
}

// ---------------------------------------------------------------------------
// Mock chat responses and file changes
// ---------------------------------------------------------------------------

/**
 * Paths that exist in the mock-fs file store pre-seeded by the mock extension.
 * Used to determine whether a textEdit should replace file content (existing)
 * or insert into an empty buffer (new file), so the real ChatEditingService
 * computes meaningful before/after diffs.
 */
const EXISTING_MOCK_FILES = new Set([
    '/mock-repo/src/index.ts',
    '/mock-repo/src/utils.ts',
    '/mock-repo/package.json',
    '/mock-repo/README.md'
]);

interface MockFileEdit {
    uri: URI;
    content: string;
}

interface MockResponse {
    text: string;
    fileEdits?: MockFileEdit[];
}

/**
 * Emit textEdit progress items for each file edit using the real ChatModel
 * pipeline. Existing files use a full-file replacement range so the real
 * ChatEditingService computes an accurate diff. New files use an
 * insert-at-beginning range.
 */
function emitFileEdits(fileEdits: MockFileEdit[], progress: (parts: IChatProgress[]) => void): void {
    for (const edit of fileEdits) {
        const isExistingFile = EXISTING_MOCK_FILES.has(edit.uri.path);
        const range = isExistingFile
            ? { startLineNumber: 1, startColumn: 1, endLineNumber: 99999, endColumn: 1 }
            : { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 };
        console.log(
            `[Sessions Web Test] Emitting textEdit for ${edit.uri.toString()} (existing: ${isExistingFile}, range: ${range.startLineNumber}-${range.endLineNumber})`
        );
        progress([{ kind: 'textEdit', uri: edit.uri, edits: [{ range, text: edit.content }], done: true }]);
    }
}

/**
 * Return canned response text and file edits keyed by user message keywords.
 *
 * File edits target URIs in the mock-fs:// filesystem. Edits for existing
 * files produce real diffs (original content from mock-fs → new content here).
 * Edits for new files produce "file created" entries.
 */
function getMockResponseWithEdits(message: string): MockResponse {
    if (/build|compile|create/i.test(message)) {
        return {
            text: `I'll help you build the project. Here are the changes:`,
            fileEdits: [
                {
                    // Modify existing file — adds build import + call
                    uri: URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: '/mock-repo/src/index.ts' }),
                    content:
                        'import { build } from "./build";\n\nexport function main() {\n\tconsole.log("Hello from mock repo");\n\tbuild();\n}\n'
                },
                {
                    // New file — creates build script
                    uri: URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: '/mock-repo/src/build.ts' }),
                    content:
                        'export async function build() {\n\tconsole.log("Building...");\n\tconsole.log("Build complete!");\n}\n'
                },
                {
                    // Modify existing file — adds build script
                    uri: URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: '/mock-repo/package.json' }),
                    content:
                        '{\n\t"name": "mock-repo",\n\t"version": "1.0.0",\n\t"scripts": {\n\t\t"build": "node src/build.ts"\n\t}\n}\n'
                }
            ]
        };
    }
    if (/fix|bug/i.test(message)) {
        return {
            text: 'I found the issue and applied the fix. The input validation has been added.',
            fileEdits: [
                {
                    // Modify existing file — adds input validation
                    uri: URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: '/mock-repo/src/utils.ts' }),
                    content:
                        'export function add(a: number, b: number): number {\n\tif (typeof a !== "number" || typeof b !== "number") {\n\t\tthrow new TypeError("Both arguments must be numbers");\n\t}\n\treturn a + b;\n}\n'
                }
            ]
        };
    }
    if (/explain|describe/i.test(message)) {
        return { text: 'This project has a simple structure with a main entry point and utility functions.' };
    }
    return {
        text: 'I understand your request. Let me work on that.\n\n1. Review the codebase\n2. Make changes\n3. Run tests'
    };
}

// ---------------------------------------------------------------------------
// Workbench contribution — registers mock chat agent and pre-seeds folder
// ---------------------------------------------------------------------------

class MockChatAgentContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.test.mockChatAgent';

    private readonly _sessionItems: IChatSessionItem[] = [];
    private readonly _itemsChangedEmitter = new Emitter<IChatSessionItemsDelta>();
    private readonly _sessionHistory = new Map<string, IChatSessionHistoryItem[]>();
    private _worktreeCounter = 0;

    constructor(
        @IChatAgentService private readonly chatAgentService: IChatAgentService,
        @IChatSessionsService
        private readonly chatSessionsService: IChatSessionsService
    ) {
        super();
        this._register(this._itemsChangedEmitter);
        this.registerMockAgents();
        this.registerMockSessionProvider();
    }

    /**
     * Track a session for sidebar display and history re-opening.
     *
     * Populates `IChatSessionItem.changes` with file change metadata so the
     * ChangesViewPane can render them for background (copilotcli) sessions.
     * Background sessions read changes from `IAgentSessionsService.model`
     * which flows through from `IChatSessionItemController.items`.
     */
    private addSessionItem(resource: URI, message: string, responseText: string, fileEdits?: MockFileEdit[]): void {
        const key = resource.toString();
        const now = Date.now();

        // Store conversation history for this session (needed for re-opening)
        if (!this._sessionHistory.has(key)) {
            this._sessionHistory.set(key, []);
        }
        this._sessionHistory
            .get(key)!
            .push(
                { type: 'request', prompt: message, participant: 'copilot' },
                {
                    type: 'response',
                    parts: [
                        {
                            kind: 'markdownContent',
                            content: {
                                value: responseText,
                                isTrusted: false,
                                supportThemeIcons: false,
                                supportHtml: false
                            }
                        }
                    ],
                    participant: 'copilot'
                }
            );

        // Build file changes for the session list (used by ChangesViewPane for background sessions)
        const changes: IChatSessionFileChange[] | undefined = fileEdits?.map((edit) => ({
            modifiedUri: edit.uri,
            insertions: edit.content.split('\n').length,
            deletions: EXISTING_MOCK_FILES.has(edit.uri.path) ? 1 : 0
        }));

        // Add or update session in list
        const existingIndex = this._sessionItems.findIndex((s) => isEqual(s.resource, resource));
        let addedOrUpdated = existingIndex !== -1 ? { ...this._sessionItems[existingIndex] } : undefined;
        if (addedOrUpdated) {
            addedOrUpdated.timing = { ...addedOrUpdated.timing, lastRequestStarted: now, lastRequestEnded: now };
            if (changes) {
                addedOrUpdated.changes = changes;
            }
            this._sessionItems[existingIndex] = addedOrUpdated;
        } else {
            addedOrUpdated = {
                resource,
                label: message.slice(0, 50) || 'Mock Session',
                status: ChatSessionStatus.Completed,
                timing: { created: now, lastRequestStarted: now, lastRequestEnded: now },
                metadata: { worktreePath: `/mock-worktrees/session-${++this._worktreeCounter}` },
                ...(changes ? { changes } : {})
            };
            this._sessionItems.push(addedOrUpdated);
        }

        if (addedOrUpdated) {
            this._itemsChangedEmitter.fire({ addedOrUpdated: [addedOrUpdated] });
        }
    }

    private registerMockAgents(): void {
        const agentIds = ['copilotcli', 'copilot-cloud-agent'];
        const extensionId = new ExtensionIdentifier('vscode.sessions-e2e-mock');

        for (const agentId of agentIds) {
            const agentData: IChatAgentData = {
                id: agentId,
                name: agentId,
                fullName: `Mock Agent (${agentId})`,
                description: 'Mock chat agent for E2E testing',
                extensionId,
                extensionVersion: '0.0.1',
                extensionPublisherId: 'vscode',
                extensionDisplayName: 'Sessions E2E Mock',
                isDefault: agentId === 'copilotcli',
                metadata: {},
                slashCommands: [],
                locations: [ChatAgentLocation.Chat],
                modes: [ChatModeKind.Ask, ChatModeKind.Agent],
                disambiguation: []
            };

            const agentImpl: IChatAgentImplementation = {
                invoke: (request, progress: (parts: IChatProgress[]) => void, _history, _token) => {
                    return asPromise(() => {
                        console.log(`[Sessions Web Test] Mock agent "${agentId}" invoked: "${request.message}"`);
                        const response = getMockResponseWithEdits(request.message);

                        // Stream the text response
                        progress([
                            {
                                kind: 'markdownContent',
                                content: {
                                    value: response.text,
                                    isTrusted: false,
                                    supportThemeIcons: false,
                                    supportHtml: false
                                }
                            }
                        ]);

                        // Emit file edits through the real ChatModel pipeline so
                        // ChatEditingService computes actual diffs
                        if (response.fileEdits) {
                            emitFileEdits(response.fileEdits, progress);
                            console.log(`[Sessions Web Test] Emitted ${response.fileEdits.length} file edits OK`);
                        }

                        this.addSessionItem(
                            request.sessionResource,
                            request.message,
                            response.text,
                            response.fileEdits
                        );
                        return { metadata: { mock: true } };
                    });
                }
            };

            try {
                this._register(this.chatAgentService.registerDynamicAgent(agentData, agentImpl));
                console.log(`[Sessions Web Test] Registered mock agent: ${agentId}`);
            } catch (err) {
                console.warn(`[Sessions Web Test] Failed to register agent ${agentId}:`, err);
            }
        }
    }

    private registerMockSessionProvider(): void {
        const schemes = ['copilotcli', 'copilot-cloud-agent'];
        for (const scheme of schemes) {
            try {
                this._register(
                    this.chatSessionsService.registerChatSessionContentProvider(scheme, {
                        provideChatSessionContent: (sessionResource, _token) => {
                            const key = sessionResource.toString();
                            // Ensure the history array is stored in _sessionHistory so
                            // addSessionItem pushes into the SAME reference returned here.
                            if (!this._sessionHistory.has(key)) {
                                this._sessionHistory.set(key, []);
                            }
                            const history = this._sessionHistory.get(key)!;
                            console.log(`[Sessions Web Test] Opening session ${key} (${history.length} history items)`);
                            const disposeEmitter = new Emitter<void>();
                            const isComplete = observableValue('isComplete', history.length > 0);
                            return Promise.resolve({
                                sessionResource,
                                history,
                                isCompleteObs: isComplete,
                                onWillDispose: disposeEmitter.event,
                                requestHandler(request, progress, _history, _token) {
                                    return asPromise(() => {
                                        console.log(`[Sessions Web Test] Session request: "${request.message}"`);
                                        const response = getMockResponseWithEdits(request.message);
                                        progress([
                                            {
                                                kind: 'markdownContent',
                                                content: {
                                                    value: response.text,
                                                    isTrusted: false,
                                                    supportThemeIcons: false,
                                                    supportHtml: false
                                                }
                                            }
                                        ]);
                                        if (response.fileEdits) {
                                            emitFileEdits(response.fileEdits, progress);
                                        }
                                        isComplete.set(true, undefined);
                                    });
                                },
                                dispose() {
                                    disposeEmitter.fire();
                                    disposeEmitter.dispose();
                                }
                            });
                        }
                    })
                );

                // Register an item controller so sessions appear in the sidebar list.
                // Only copilotcli (Background) sessions need real items — the
                // copilot-cloud-agent controller must return an empty array to
                // prevent it from overwriting sessions with the wrong providerType
                // during a full model resolve.
                const controllerItems = scheme === 'copilotcli' ? this._sessionItems : [];
                this._register(
                    this.chatSessionsService.registerChatSessionItemController(scheme, {
                        onDidChangeChatSessionItems: this._itemsChangedEmitter.event,
                        get items() {
                            return controllerItems;
                        },
                        async refresh() {
                            /* in-memory, no-op */
                        }
                    })
                );

                console.log(`[Sessions Web Test] Registered session provider for scheme: ${scheme}`);
            } catch (err) {
                console.warn(`[Sessions Web Test] Failed to register session provider for ${scheme}:`, err);
            }
        }

        // Cloud sessions take their model list from the provider's `models`
        // option group rather than from registered language models; without it
        // the composer reports "No models available" and cannot send.
        const mockModel: IChatSessionProviderOptionItem = { id: 'mock-gpt', name: 'Mock GPT', default: true };
        this.chatSessionsService.setOptionGroupsForSessionType('copilot-cloud-agent', 0, [
            {
                id: 'models',
                name: 'Models',
                selected: mockModel,
                items: [mockModel, { id: 'mock-gpt-mini', name: 'Mock GPT Mini' }]
            }
        ]);
    }
}

// Register the contribution so it runs during workbench startup
registerWorkbenchContribution2(MockChatAgentContribution.ID, MockChatAgentContribution, WorkbenchPhase.BlockStartup);

const mockProviderId = 'sessions-e2e';
const mockFolderUri = URI.from({ scheme: 'mock-fs', authority: 'mock-repo', path: '/mock-repo' });

class MockAgentHostGroupContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.test.mockAgentHostGroup';

    constructor(
        @IAgentHostFilterService agentHostFilterService: IAgentHostFilterService,
        @ISessionsProvidersService providers: ISessionsProvidersService,
        @IChatSessionsService chatSessions: IChatSessionsService,
        @IFileService fileService: IFileService,
        @IChatService chatService: IChatService
    ) {
        super();
        const workspace: ISessionWorkspace = {
            uri: mockFolderUri,
            label: 'mock-repo',
            icon: Codicon.repo,
            folders: [
                { root: mockFolderUri, workingDirectory: mockFolderUri, name: 'mock-repo', description: undefined }
            ],
            requiresWorkspaceTrust: false,
            isVirtualWorkspace: true
        };
        const type = {
            id: 'copilotcli',
            label: 'Mock Agent',
            icon: Codicon.vm,
            authRequirement: SessionTypeAuthRequirement.None
        };
        const changed = this._register(new Emitter<ISessionChangeEvent>());
        const local = fileService.getProvider('file');
        async function createWorktree(path: string) {
            if (local instanceof HTMLFileSystemProvider) {
                const root = await navigator.storage.getDirectory();
                await local.registerDirectoryHandle(await root.getDirectoryHandle('mock-worktrees', { create: true }));
            }
            const uri = URI.file(path);
            await fileService.createFolder(uri);
            return uri;
        }
        if (!local) {
            this._register(fileService.registerProvider('file', this._register(new InMemoryFileSystemProvider())));
        }
        const sessions = new Map<string, ReturnType<typeof createSession>>();
        const findSession = (uri: URI) => [...sessions.values()].find((session) => isEqual(session.resource, uri));
        this._register(
            chatSessions.onDidChangeSessionItems((delta) => {
                for (const item of delta.addedOrUpdated ?? []) {
                    const session = findSession(item.resource);
                    if (session && Array.isArray(item.changes)) {
                        session.changes.set(item.changes, undefined);
                    }
                    const worktree = item.metadata?.worktreePath;
                    if (
                        session &&
                        typeof worktree === 'string' &&
                        /^\/mock-worktrees\/session-\d+$/.test(worktree) &&
                        session.workspace.get().isVirtualWorkspace
                    ) {
                        void createWorktree(worktree).then((workingDirectory) => {
                            session.workspace.set(
                                {
                                    ...workspace,
                                    isVirtualWorkspace: false,
                                    folders: [{ ...workspace.folders[0], workingDirectory }]
                                },
                                undefined
                            );
                        });
                    }
                }
            })
        );
        function createSession() {
            const id = generateUuid();
            const changes = observableValue<readonly IChatSessionFileChange[]>('changes', []);
            const chat = {
                resource: URI.from({ scheme: type.id, path: `/${id}` }),
                createdAt: new Date(),
                updatedAt: constObservable(new Date()),
                workspace: observableValue<ISessionWorkspace>('workspace', workspace),
                title: observableValue<string>('title', 'New Chat'),
                status: observableValue<SessionStatus>('status', SessionStatus.Untitled),
                changes,
                checkpoints: constObservable(undefined),
                changesets: constObservable([
                    {
                        id: SESSION_CHANGES_CHANGESET_ID,
                        label: 'Session Changes',
                        changes,
                        isEnabled: constObservable(true),
                        isDefault: constObservable(true),
                        isLoadingChanges: constObservable(false),
                        operations: constObservable([]),
                        originalCheckpointRef: constObservable(undefined),
                        modifiedCheckpointRef: constObservable(undefined),
                        invokeOperation(operation) {
                            return asPromise(() => {
                                throw new Error(`Unknown operation ${operation}`);
                            });
                        }
                    }
                ]),
                modelId: constObservable(undefined),
                modelSource: constObservable(undefined),
                mode: constObservable(undefined),
                isArchived: constObservable(false),
                isRead: constObservable(true),
                interactivity: constObservable(ChatInteractivity.Full),
                description: constObservable(undefined),
                lastTurnEnd: constObservable(undefined)
            } satisfies IChat;
            return {
                ...chat,
                sessionId: `${mockProviderId}:${id}`,
                providerId: mockProviderId,
                sessionType: type.id,
                harness: type.id,
                environment: 'mock-host',
                icon: type.icon,
                loading: constObservable(false),
                application: constObservable({ id: 'vscode', label: 'VS Code' }),
                chats: constObservable([chat]),
                mainChat: constObservable(chat),
                capabilities: constObservable({ supportsMultipleChats: false })
            } satisfies ISession;
        }
        const provider: Partial<ISessionsProvider> = {
            id: mockProviderId,
            label: 'Mock Host',
            icon: Codicon.vm,
            order: 0,
            environment: { id: 'mock-host', label: 'Mock Host' },
            sessionTypes: [type],
            browseActions: [],
            onDidChangeSessionTypes: Event.None,
            onDidChangeSessions: changed.event,
            onDidMoveChat: Event.None,
            onDidChangeModels: Event.None,
            getSessionTypes: () => [type],
            resolveWorkspace: (uri) => (isEqual(uri, mockFolderUri) ? workspace : undefined),
            getSessions: () =>
                [...sessions.values()].filter((session) => session.status.get() !== SessionStatus.Untitled),
            getSession: findSession,
            getNestedChatWorkspaceSupport: () => undefined,
            canMoveSessionUnder: () => false,
            canMoveChat: () => false,
            getModelsSnapshot: () => ({
                models: [],
                desiredModelResolution: { kind: 'notRequested' },
                modelTarget: undefined
            }),
            getModelPickerOptions: () => ({ showUnavailableFeatured: false, showManageModelsAction: false }),
            setModel() {},
            setSessionReadState: async () => {},
            createNewSession() {
                const session = createSession();
                sessions.set(session.sessionId, session);
                return session;
            },
            deleteNewSession(id) {
                sessions.delete(id);
            },
            createNewChat: (id) => asPromise(() => sessions.get(id)!.mainChat.get()),
            async sendRequest(id, resource, options) {
                const session = sessions.get(id)!;
                const ref = await chatService.acquireOrLoadSession(
                    resource,
                    ChatAgentLocation.Chat,
                    CancellationToken.None
                );
                if (!ref) {
                    throw new Error('Failed to load mock chat');
                }
                try {
                    const result = await chatService.sendRequest(resource, options.query, {
                        attachedContext: options.attachedContext,
                        onDidCreateResponse: options.onDidCreateResponse
                    });
                    if (result.kind === 'rejected') {
                        throw new Error(result.reason);
                    }
                    session.title.set(options.query, undefined);
                    session.status.set(SessionStatus.InProgress, undefined);
                    changed.fire({ added: [session], changed: [], removed: [] });
                    if (result.kind === 'sent') {
                        await result.data.responseCompletePromise;
                    }
                    session.status.set(SessionStatus.Completed, undefined);
                    return session;
                } finally {
                    ref.dispose();
                }
            }
        };
        this._register(providers.registerProvider(provider as ISessionsProvider));
        this._register(
            agentHostFilterService.registerHostGroup({
                id: 'mock-host',
                label: 'Mock Host',
                connectable: false,
                sessionCreationProviderId: mockProviderId
            })
        );
        console.log('[Sessions Web Test] Registered mock agent host group');
    }
}

registerWorkbenchContribution2(
    MockAgentHostGroupContribution.ID,
    MockAgentHostGroupContribution,
    WorkbenchPhase.BlockStartup
);

// ---------------------------------------------------------------------------
// MockLanguageModelContribution — the composer's Send button stays disabled
// until a user-selectable model exists. Register a mock vendor and one model
// that streams a canned reply.
// ---------------------------------------------------------------------------

class MockLanguageModelContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'sessions.test.mockLanguageModel';

    constructor(@ILanguageModelsService languageModelsService: ILanguageModelsService) {
        super();

        const vendor = 'mock-vendor';
        const metadata: ILanguageModelChatMetadata = {
            extension: new ExtensionIdentifier('vscode.sessions-e2e-mock'),
            name: 'Mock GPT',
            id: 'mock-gpt',
            vendor,
            version: '1.0',
            family: 'mock',
            maxInputTokens: 128000,
            maxOutputTokens: 8192,
            isDefaultForLocation: { [ChatAgentLocation.Chat]: true },
            isUserSelectable: true,
            capabilities: { agentMode: true, toolCalling: true, vision: false },
            // Expose a reasoning-effort setting so the model picker (and the
            // phone's Configure Session sheet) show a Thinking section.
            configurationSchema: {
                type: 'object',
                properties: {
                    reasoningEffort: {
                        type: 'string',
                        group: 'navigation',
                        enum: ['low', 'medium', 'high'],
                        enumItemLabels: ['Low', 'Medium', 'High'],
                        default: 'medium',
                        description: 'How much reasoning the mock model does before answering.'
                    }
                }
            }
        };

        languageModelsService.deltaLanguageModelChatProviderDescriptors(
            [
                {
                    vendor,
                    displayName: 'Mock Vendor',
                    configuration: undefined,
                    managementCommand: undefined,
                    when: undefined
                }
            ],
            []
        );
        // Models are resolved when the provider reports a change, not when it
        // registers, so announce once after registering or the picker stays empty.
        const onDidChange = this._register(new Emitter<void>());
        this._register(
            languageModelsService.registerLanguageModelProvider(vendor, {
                onDidChange: onDidChange.event,
                provideLanguageModelChatInfo: () =>
                    asPromise(() => [{ metadata, identifier: `${vendor}/${metadata.id}` }]),
                sendChatRequest: () =>
                    asPromise(() => ({
                        stream: AsyncIterableObject.fromArray([
                            { type: 'text', value: 'This is a mock model response.' } as const
                        ]),
                        result: Promise.resolve(undefined)
                    })),
                provideTokenCount: (_modelId, message) =>
                    asPromise(() => (typeof message === 'string' ? message : JSON.stringify(message)).length / 4)
            })
        );
        onDidChange.fire();
        void languageModelsService.selectLanguageModels({ vendor }).then((ids) => {
            console.log(
                `[Sessions Web Test] Registered mock language model; resolved ${ids.length} model(s): ${ids.join(', ')}; known ids: ${languageModelsService.getLanguageModelIds().join(', ')}`
            );
        });
    }
}

registerWorkbenchContribution2(
    MockLanguageModelContribution.ID,
    MockLanguageModelContribution,
    WorkbenchPhase.BlockStartup
);

// ---------------------------------------------------------------------------
// MockGitService — resolves immediately instead of waiting 10s for delegate
// ---------------------------------------------------------------------------

class MockGitService implements IGitService {
    declare readonly _serviceBrand: undefined;
    readonly repositories: Iterable<IGitRepository> = [];
    setDelegate(_delegate: IGitExtensionDelegate) {
        return Disposable.None;
    }
    openRepository(_uri: URI) {
        return Promise.resolve(undefined);
    }
}

// ---------------------------------------------------------------------------
// TestSessionsBrowserMain
// ---------------------------------------------------------------------------

/**
 * Test variant of SessionsBrowserMain that injects mock services
 * for E2E testing. Mock singletons are patched into the global
 * singleton registry before `super.open()` so they take effect
 * during both `BrowserMain.initServices()` and `Workbench.initServices()`.
 * Original descriptors are restored when the workbench shuts down.
 */
export class TestSessionsBrowserMain extends SessionsBrowserMain {
    private _savedDescriptors: ReturnType<typeof getSingletonServiceDescriptors> = [];

    constructor(
        domElement: HTMLElement,
        configuration: IWorkbenchConstructionOptions,
        workbenchFactory: SessionsWorkbenchFactory
    ) {
        super(domElement, configuration, workbenchFactory);
    }

    override async open(): Promise<IWorkbench> {
        // Patch the global singleton registry BEFORE super.open() calls initServices().
        // getSingletonServiceDescriptors() returns the mutable internal array, so
        // replacing entries here ensures both BrowserMain and Workbench pick up mocks.
        const registry = getSingletonServiceDescriptors();
        const overrides: ReturnType<typeof getSingletonServiceDescriptors> = [
            [IChatEntitlementService, new SyncDescriptor(MockChatEntitlementService)],
            [IDefaultAccountService, new SyncDescriptor(MockDefaultAccountService)],
            [IGitService, new SyncDescriptor(MockGitService)]
        ];
        for (const [serviceId, mockDescriptor] of overrides) {
            const idx = registry.findIndex(([id]) => id === serviceId);
            if (idx !== -1) {
                this._savedDescriptors.push([serviceId, registry[idx][1]]);
                registry[idx] = [serviceId, mockDescriptor];
            } else {
                registry.push([serviceId, mockDescriptor]);
            }
        }

        const workbench = await super.open();

        // Restore original descriptors now that the workbench has started,
        // so subsequent tests in the same process are not affected.
        for (const [serviceId, original] of this._savedDescriptors) {
            const idx = registry.findIndex(([id]) => id === serviceId);
            if (idx !== -1) {
                registry[idx] = [serviceId, original];
            }
        }

        return workbench;
    }

    private preseedFolder(storageService: IStorageService): void {
        // Seed recent workspaces so resolveWorkspace() can hydrate the selection
        const recentWorkspaces = JSON.stringify([
            { uri: mockFolderUri.toJSON(), providerId: mockProviderId, checked: true }
        ]);
        storageService.store(
            'sessions.recentlyPickedWorkspaces',
            recentWorkspaces,
            StorageScope.PROFILE,
            StorageTarget.MACHINE
        );

        console.log(`[Sessions Web Test] Pre-seeded folder: ${mockFolderUri.toString()}`);
    }

    protected override createWorkbench(
        domElement: HTMLElement,
        serviceCollection: ServiceCollection,
        logService: ILogService
    ): IBrowserMainWorkbench {
        // Register mock-fs:// provider so all services can resolve workspace files
        registerMockFileSystemProvider(serviceCollection);

        this.preseedFolder(serviceCollection.get(IStorageService) as IStorageService);

        return super.createWorkbench(domElement, serviceCollection, logService);
    }
}
