/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { isAbsolute } from '@vswork/core/common/path.js';
import { basename } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { isITextModel } from '@vswork/editor/common/model.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';

import { IsSessionsWindowContext } from '../../../../common/contextkeys.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { ChatSendResult, IChatService } from '../../common/chatService/chatService.js';
import { IChatSessionsService, ResolvedChatSessionsExtensionPoint } from '../../common/chatSessionsService.js';
import { ChatAgentLocation } from '../../common/constants.js';
import { ChatModel } from '../../common/model/chatModel.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { IChatAgentService } from '../../common/participants/chatAgents.js';
import { ChatRequestParser } from '../../common/requestParser/chatRequestParser.js';
import { getAgentSessionProvider, getAgentSessionProviderName } from '../agentSessions/agentSessions.js';
import { IAgentSessionsService } from '../agentSessions/agentSessionsService.js';
import { getDynamicVariablesForWidget, getSelectedToolAndToolSetsForWidget } from '../attachments/chatVariables.js';
import { IChatWidget, IChatWidgetService, isIChatViewViewContext } from '../chat.js';

/**
 * Extracts the "owner/repo" name-with-owner from a git remote URL.
 * Supports HTTPS (https://github.com/owner/repo.git) and SSH (git@github.com:owner/repo.git) formats.
 */
function extractNwoFromRemoteUrl(remoteUrl: string): string | undefined {
    const match = remoteUrl.match(/(?:github\.com)[/:](?<owner>[^/]+)\/(?<repo>[^/.]+)/);
    if (match?.groups) {
        return `${match.groups.owner}/${match.groups.repo}`;
    }
    return undefined;
}

/**
 * Resolves GitHub NWO from a local git repository path by reading `.git/config`.
 * Handles both regular repos and git worktrees.
 */
async function resolveGitRemoteNwo(repoPath: string, fileService: IFileService): Promise<string | undefined> {
    try {
        const gitPath = `${repoPath}/.git`;
        const gitUri = URI.file(gitPath);

        let configUri: URI;
        try {
            const stat = await fileService.stat(gitUri);
            if (stat.isDirectory) {
                // Regular git repo
                configUri = URI.file(`${gitPath}/config`);
            } else {
                // Git worktree — .git is a file with "gitdir: <path>"
                const gitFile = await fileService.readFile(gitUri);
                const gitDir = gitFile.value
                    .toString()
                    .trim()
                    .replace(/^gitdir:\s*/, '');
                // Resolve relative paths
                const resolvedGitDir = gitDir.startsWith('/') ? gitDir : `${repoPath}/${gitDir}`;
                // The config is in the common dir (parent of worktree git dirs)
                // e.g., gitdir points to /repo/.git/worktrees/name, config is at /repo/.git/config
                const commonDir = resolvedGitDir.replace(/\/worktrees\/[^/]+$/, '');
                configUri = URI.file(`${commonDir}/config`);
            }
        } catch {
            // .git doesn't exist
            return undefined;
        }

        const content = await fileService.readFile(configUri);
        const configText = content.value.toString();

        // Parse remote "origin" URL from git config
        const remoteMatch = configText.match(/\[remote\s+"origin"\][^[]*url\s*=\s*(.+)/m);
        if (remoteMatch?.[1]) {
            return extractNwoFromRemoteUrl(remoteMatch[1].trim());
        }
    } catch {
        // File not found or not readable
    }
    return undefined;
}

const NEW_CHAT_SESSION_ACTION_ID = 'workbench.action.chat.openNewSessionEditor';

const MAX_DELEGATION_TRANSCRIPT_LENGTH = 20_000;

/**
 * Minimal shape of a chat request needed to build a delegation transcript.
 * Kept structural so {@link buildDelegationTranscript} can be unit-tested
 * without constructing a full chat model.
 */
export interface IDelegationTranscriptRequest {
    readonly message: { readonly text: string };
    readonly response?: { readonly response?: { getMarkdown(): string } };
}

/**
 * Builds a plain-text transcript of a prior conversation for handing off
 * (delegating) to another session type. The transcript is truncated to the
 * most recent {@link maxLength} characters to avoid exceeding the target
 * model's token limits.
 */
export function buildDelegationTranscript(
    requests: readonly IDelegationTranscriptRequest[],
    maxLength: number = MAX_DELEGATION_TRANSCRIPT_LENGTH
): string {
    let transcript = requests
        .map((req) => {
            const userMsg = `User: ${req.message.text}`;
            const respMsg = req.response?.response ? `Assistant: ${req.response.response.getMarkdown()}` : '';
            return respMsg ? `${userMsg}\n${respMsg}` : userMsg;
        })
        .join('\n\n');
    if (transcript.length > maxLength) {
        transcript = transcript.substring(transcript.length - maxLength);
    }
    return transcript;
}

export class CreateRemoteAgentJobAction {
    constructor() {}

    private openUntitledEditor(
        commandService: ICommandService,
        continuationTarget: ResolvedChatSessionsExtensionPoint
    ) {
        commandService
            .executeCommand(`${NEW_CHAT_SESSION_ACTION_ID}.${continuationTarget.type}`)
            ?.catch(onUnexpectedError);
    }

    /**
     * Extracts the GitHub "owner/repo" NWO from the source session by checking
     * multiple data sources: chat model repoData, session metadata, and session options.
     */
    private async extractRepoNwoFromSession(
        agentSessionsService: IAgentSessionsService,
        chatSessionsService: IChatSessionsService,
        fileService: IFileService,
        sessionResource: URI,
        chatModel: ChatModel
    ): Promise<string | undefined> {
        // 1. Try chat model's repoData (populated when local git repo exists)
        const repoData = chatModel.repoData;
        if (repoData?.remoteUrl) {
            const nwo = extractNwoFromRemoteUrl(repoData.remoteUrl);
            if (nwo) {
                return nwo;
            }
        }

        // 2. Try agent session metadata (populated by session providers)
        const agentSession = agentSessionsService.getSession(sessionResource);
        if (agentSession?.metadata) {
            const metadata = agentSession.metadata;

            // Cloud sessions set name/owner in metadata
            const owner = metadata.owner as string | undefined;
            const name = metadata.name as string | undefined;
            if (owner && name) {
                return `${owner}/${name}`;
            }

            // Background sessions may set repositoryNwo directly
            const repositoryNwo = metadata.repositoryNwo as string | undefined;
            if (repositoryNwo?.includes('/')) {
                return repositoryNwo;
            }

            // Background sessions may set repositoryUrl
            const repositoryUrl = metadata.repositoryUrl as string | undefined;
            if (repositoryUrl) {
                const nwo = extractNwoFromRemoteUrl(repositoryUrl);
                if (nwo) {
                    return nwo;
                }
            }

            // Background sessions set workingDirectoryPath — resolve git remote from it
            const workingDir = metadata.workingDirectoryPath ?? metadata.repositoryPath ?? metadata.worktreePath;
            if (workingDir) {
                const nwo = await resolveGitRemoteNwo(workingDir, fileService);
                if (nwo) {
                    return nwo;
                }
            }
        }

        // 3. Try session options (repository picker selection)
        // Cloud sessions use 'repositories', sessions window uses 'repository'
        for (const optionId of ['repositories', 'repository']) {
            const repoOption = chatSessionsService.getSessionOption(sessionResource, optionId);
            if (repoOption) {
                const optionValue = typeof repoOption === 'string' ? repoOption : (repoOption as { id: string }).id;
                if (optionValue) {
                    // Check if it's already a "owner/repo" NWO (exactly two segments)
                    const segments = optionValue.split('/').filter(Boolean);
                    if (segments.length === 2) {
                        return optionValue;
                    }
                    // Try extracting NWO from a URL
                    const nwo = extractNwoFromRemoteUrl(optionValue);
                    if (nwo) {
                        return nwo;
                    }
                    // Try parsing as URI (e.g. github-remote-file://github/owner/repo/...)
                    try {
                        const uri = URI.parse(optionValue);
                        if (uri.authority === 'github') {
                            const parts = uri.path.split('/').filter(Boolean);
                            if (parts.length >= 2) {
                                return `${parts[0]}/${parts[1]}`;
                            }
                        }
                    } catch {
                        /* ignore */
                    }
                    // Local filesystem path — resolve git remote
                    if (isAbsolute(optionValue)) {
                        const nwoFromGit = await resolveGitRemoteNwo(optionValue, fileService);
                        if (nwoFromGit) {
                            return nwoFromGit;
                        }
                    }
                }
            }
        }

        return undefined;
    }

    async run(
        accessor: ServicesAccessor,
        continuationTarget: ResolvedChatSessionsExtensionPoint,
        _widget?: IChatWidget
    ) {
        const contextKeyService = accessor.get(IContextKeyService);
        const commandService = accessor.get(ICommandService);
        const widgetService = accessor.get(IChatWidgetService);
        const chatAgentService = accessor.get(IChatAgentService);
        const chatService = accessor.get(IChatService);
        const editorService = accessor.get(IEditorService);
        const agentSessionsService = accessor.get(IAgentSessionsService);
        const chatSessionsService = accessor.get(IChatSessionsService);
        const fileService = accessor.get(IFileService);
        const instantiationService = accessor.get(IInstantiationService);

        const remoteJobCreatingKey = ChatContextKeys.remoteJobCreating.bindTo(contextKeyService);

        try {
            remoteJobCreatingKey.set(true);

            const widget = _widget ?? widgetService.lastFocusedWidget;
            if (!widget || !widget.viewModel) {
                return this.openUntitledEditor(commandService, continuationTarget);
            }

            // todo@connor4312: remove 'as' cast
            const chatModel = widget.viewModel.model as ChatModel;
            if (!chatModel) {
                return;
            }

            const sessionResource = widget.viewModel.sessionResource;
            const chatRequests = chatModel.getRequests();
            let userPrompt = widget.getInput();
            if (!userPrompt) {
                if (!chatRequests.length) {
                    return this.openUntitledEditor(commandService, continuationTarget);
                }
                userPrompt = 'implement this.';
            }

            const attachedContext = widget.input.getAttachedAndImplicitContext();
            widget.input.acceptInput(true)?.catch(onUnexpectedError);

            // For inline editor mode, add selection or cursor information
            if (widget.location === ChatAgentLocation.EditorInline) {
                const activeEditor = editorService.activeTextEditorControl;
                if (activeEditor) {
                    const model = activeEditor.getModel();
                    let activeEditorUri: URI | undefined = undefined;
                    if (model && isITextModel(model)) {
                        activeEditorUri = model.uri;
                    }
                    const selection = activeEditor.getSelection();
                    if (activeEditorUri && selection) {
                        attachedContext.add({
                            kind: 'file',
                            id: 'vscode.implicit.selection',
                            name: basename(activeEditorUri),
                            value: { uri: activeEditorUri, range: selection }
                        });
                    }
                }
            }

            const continuationTargetType = continuationTarget.type;

            const isSessionsWindow = IsSessionsWindowContext.getValue(contextKeyService);
            const sourceSessionType = getAgentSessionProvider(sessionResource) ?? getChatSessionType(sessionResource);
            if (isSessionsWindow && sourceSessionType && sourceSessionType !== continuationTargetType) {
                const isSidebar = isIChatViewViewContext(widget.viewContext);

                // process paste attachments, so for those we inline it into the prompt.
                const transcript = buildDelegationTranscript(chatRequests);
                const sourceContribution = chatSessionsService
                    .getAllChatSessionContributions()
                    .find((c) => c.type === sourceSessionType || getAgentSessionProvider(c.type) === sourceSessionType);
                const sourceName = sourceContribution?.displayName ?? getAgentSessionProviderName(sourceSessionType);
                const continuationContext = attachedContext.asArray();
                let handoffPrompt = userPrompt;
                if (transcript) {
                    handoffPrompt = localize(
                        'chat.delegation.inlinePrompt',
                        'The following is the conversation history from a previous {0} session. Continue working on it.\n\n{1}\n\nUser: {2}',
                        sourceName,
                        transcript,
                        userPrompt
                    );
                }

                // Extract repository info from the source session to pass to the target session
                const initialSessionOptions = new Map<string, string>();
                const repoNwo = await this.extractRepoNwoFromSession(
                    agentSessionsService,
                    chatSessionsService,
                    fileService,
                    sessionResource,
                    chatModel
                );
                if (repoNwo) {
                    initialSessionOptions.set('repositories', repoNwo);
                }

                const actionId = isSidebar
                    ? `workbench.action.chat.openNewSessionSidebar.${continuationTargetType}`
                    : `${NEW_CHAT_SESSION_ACTION_ID}.${continuationTargetType}`;
                await commandService.executeCommand(actionId, {
                    prompt: handoffPrompt,
                    attachedContext: continuationContext,
                    initialSessionOptions: initialSessionOptions.size > 0 ? initialSessionOptions : undefined
                });
                return;
            }

            const defaultAgent = chatAgentService.getDefaultAgent(ChatAgentLocation.Chat);
            const requestParser = instantiationService.createInstance(ChatRequestParser);
            const context = { sessionType: getChatSessionType(sessionResource) };
            // Add the request to the model first
            const parsedRequest = requestParser.parseChatRequestWithReferences(
                getDynamicVariablesForWidget(widget),
                getSelectedToolAndToolSetsForWidget(widget),
                userPrompt,
                ChatAgentLocation.Chat,
                context
            );
            const addedRequest = chatModel.addRequest(
                parsedRequest,
                { variables: attachedContext.asArray() },
                0,
                undefined,
                defaultAgent
            );

            await chatService.removeRequest(sessionResource, addedRequest.id);
            const sendResult = await chatService.sendRequest(sessionResource, userPrompt, {
                agentIdSilent: continuationTargetType,
                attachedContext: attachedContext.asArray(),
                ...widget.getSelectedModelRequestOptions(),
                ...widget.getModeRequestOptions()
            });

            if (ChatSendResult.isSent(sendResult)) {
                await widget.handleDelegationExitIfNeeded(defaultAgent, sendResult.data.agent);
            }
        } catch (e) {
            console.error('[Delegation] Error creating remote coding agent job', e);
            throw e;
        } finally {
            remoteJobCreatingKey.set(false);
        }
    }
}
