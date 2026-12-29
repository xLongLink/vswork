/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { CancellationToken, CancellationTokenSource } from '@vswork/core/common/cancellation.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';

import { IChatFollowup, IChatProgress } from '../../../../src/contrib/chat/common/chatService/chatService.js';
import { ChatAgentLocation, ChatModeKind } from '../../../../src/contrib/chat/common/constants.js';
import { IChatModel } from '../../../../src/contrib/chat/common/model/chatModel.js';
import {
    IChatAgent,
    IChatAgentCommand,
    IChatAgentCompletionItem,
    IChatAgentData,
    IChatAgentHistoryEntry,
    IChatAgentImplementation,
    IChatAgentMetadata,
    IChatAgentRequest,
    IChatAgentResult,
    IChatAgentService,
    IChatParticipantDetectionProvider,
    UserSelectedTools
} from '../../../../src/contrib/chat/common/participants/chatAgents.js';
import {
    IVoiceChatSessionOptions,
    IVoiceChatTextEvent,
    VoiceChatService
} from '../../../../src/contrib/chat/common/voiceChatService.js';
import {
    ISpeechProvider,
    ISpeechService,
    ISpeechToTextEvent,
    ISpeechToTextSession,
    ITextToSpeechSession,
    IVoiceLiveSessionProvider,
    IVoiceLiveSessionResult,
    KeywordRecognitionStatus,
    SpeechToTextStatus
} from '../../../../src/contrib/speech/common/speechService.js';
import { nullExtensionDescription } from '../../../../src/services/extensions/common/extensions.js';

suite('VoiceChat', () => {
    class TestChatAgentCommand implements IChatAgentCommand {
        constructor(
            readonly name: string,
            readonly description: string
        ) {}
    }

    class TestChatAgent implements IChatAgent {
        extensionId: ExtensionIdentifier = nullExtensionDescription.identifier;
        extensionVersion: string | undefined = undefined;
        extensionPublisher = '';
        extensionDisplayName = '';
        extensionPublisherId = '';
        locations: ChatAgentLocation[] = [ChatAgentLocation.Chat];
        modes = [ChatModeKind.Ask];
        public readonly name: string;
        constructor(
            readonly id: string,
            readonly slashCommands: IChatAgentCommand[]
        ) {
            this.name = id;
        }
        fullName?: string | undefined;
        description?: string | undefined;
        when?: string | undefined;
        publisherDisplayName?: string | undefined;
        isDefault?: boolean | undefined;
        isDynamic?: boolean | undefined;
        disambiguation: { category: string; description: string; examples: string[] }[] = [];
        provideFollowups?(
            _request: IChatAgentRequest,
            _result: IChatAgentResult,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<IChatFollowup[]> {
            throw new Error('Method not implemented.');
        }
        setRequestTools(_requestId: string, _tools: UserSelectedTools): void {}
        setYieldRequested(_requestId: string, _value: boolean): void {}
        invoke(
            _request: IChatAgentRequest,
            _progress: (part: IChatProgress[]) => void,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<IChatAgentResult> {
            throw new Error('Method not implemented.');
        }
        metadata = {};
    }

    const agents: IChatAgent[] = [
        new TestChatAgent('workspace', [
            new TestChatAgentCommand('fix', 'fix'),
            new TestChatAgentCommand('explain', 'explain')
        ]),
        new TestChatAgent('vscode', [new TestChatAgentCommand('search', 'search')])
    ];

    class TestChatAgentService implements IChatAgentService {
        _serviceBrand: undefined;
        readonly onDidChangeAgents = Event.None;
        readonly onWillInvokeAgent = Event.None;
        registerAgentImplementation(_id: string, _agent: IChatAgentImplementation): IDisposable {
            throw new Error();
        }
        registerDynamicAgent(_data: IChatAgentData, _agentImpl: IChatAgentImplementation): IDisposable {
            throw new Error('Method not implemented.');
        }
        invokeAgent(
            _id: string,
            _request: IChatAgentRequest,
            _progress: (part: IChatProgress[]) => void,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<IChatAgentResult> {
            throw new Error();
        }
        setRequestTools(_agent: string, _requestId: string, _tools: UserSelectedTools): void {}
        setYieldRequested(_agent: string, _requestId: string, _value: boolean): void {}
        getFollowups(
            _id: string,
            _request: IChatAgentRequest,
            _result: IChatAgentResult,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<IChatFollowup[]> {
            throw new Error();
        }
        getActivatedAgents(): IChatAgent[] {
            return agents;
        }
        getAgents(): IChatAgent[] {
            return agents;
        }
        getDefaultAgent(): IChatAgent | undefined {
            throw new Error();
        }
        getContributedDefaultAgent(): IChatAgentData | undefined {
            throw new Error();
        }
        registerAgent(_id: string, _data: IChatAgentData): IDisposable {
            throw new Error('Method not implemented.');
        }
        getAgent(_id: string): IChatAgentData | undefined {
            throw new Error('Method not implemented.');
        }
        getAgentsByName(_name: string): IChatAgentData[] {
            throw new Error('Method not implemented.');
        }
        updateAgent(_id: string, _updateMetadata: IChatAgentMetadata): void {
            throw new Error('Method not implemented.');
        }
        getAgentByFullyQualifiedId(_id: string): IChatAgentData | undefined {
            throw new Error('Method not implemented.');
        }
        registerAgentCompletionProvider(
            _id: string,
            _provider: (query: string, token: CancellationToken) => Promise<IChatAgentCompletionItem[]>
        ): IDisposable {
            throw new Error('Method not implemented.');
        }
        getAgentCompletionItems(
            _id: string,
            _query: string,
            _token: CancellationToken
        ): Promise<IChatAgentCompletionItem[]> {
            throw new Error('Method not implemented.');
        }
        agentHasDupeName(_id: string): boolean {
            throw new Error('Method not implemented.');
        }
        getChatTitle(
            _id: string,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<string | undefined> {
            throw new Error('Method not implemented.');
        }
        getChatSummary(
            _id: string,
            _history: IChatAgentHistoryEntry[],
            _token: CancellationToken
        ): Promise<string | undefined> {
            throw new Error('Method not implemented.');
        }
        hasToolsAgent: boolean = false;
        hasChatParticipantDetectionProviders(): boolean {
            throw new Error('Method not implemented.');
        }
        registerChatParticipantDetectionProvider(
            _handle: number,
            _provider: IChatParticipantDetectionProvider
        ): IDisposable {
            throw new Error('Method not implemented.');
        }
        detectAgentOrCommand(
            _request: IChatAgentRequest,
            _history: IChatAgentHistoryEntry[],
            _options: { location: ChatAgentLocation },
            _token: CancellationToken
        ): Promise<{ agent: IChatAgentData; command?: IChatAgentCommand } | undefined> {
            throw new Error('Method not implemented.');
        }
    }

    class TestSpeechService implements ISpeechService {
        _serviceBrand: undefined;

        onDidChangeHasSpeechProvider = Event.None;

        readonly hasSpeechProvider = true;
        readonly hasActiveSpeechToTextSession = false;
        readonly hasActiveTextToSpeechSession = false;
        readonly hasActiveKeywordRecognition = false;

        registerSpeechProvider(_identifier: string, _provider: ISpeechProvider): IDisposable {
            throw new Error('Method not implemented.');
        }
        registerVoiceLiveSessionProvider(_identifier: string, _provider: IVoiceLiveSessionProvider): IDisposable {
            throw new Error('Method not implemented.');
        }
        createVoiceLiveSession(): Promise<IVoiceLiveSessionResult | undefined> {
            throw new Error('Method not implemented.');
        }
        onDidStartSpeechToTextSession = Event.None;
        onDidEndSpeechToTextSession = Event.None;

        createSpeechToTextSession(_token: CancellationToken): Promise<ISpeechToTextSession> {
            return asPromise(() => {
                return { onDidChange: emitter.event };
            });
        }

        onDidStartTextToSpeechSession = Event.None;
        onDidEndTextToSpeechSession = Event.None;

        createTextToSpeechSession(_token: CancellationToken): Promise<ITextToSpeechSession> {
            return asPromise(() => {
                return { onDidChange: Event.None, synthesize: async () => {} };
            });
        }

        onDidStartKeywordRecognition = Event.None;
        onDidEndKeywordRecognition = Event.None;
        recognizeKeyword(_token: CancellationToken): Promise<KeywordRecognitionStatus> {
            throw new Error('Method not implemented.');
        }
    }

    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    let emitter: Emitter<ISpeechToTextEvent>;

    let service: VoiceChatService;
    let event: IVoiceChatTextEvent | undefined;

    async function createSession(options: IVoiceChatSessionOptions) {
        const cts = new CancellationTokenSource();
        disposables.add(toDisposable(() => cts.dispose(true)));
        const session = await service.createVoiceChatSession(cts.token, options);
        disposables.add(
            session.onDidChange((e) => {
                event = e;
            })
        );
    }

    setup(() => {
        emitter = disposables.add(new Emitter<ISpeechToTextEvent>());
        service = disposables.add(
            new VoiceChatService(new TestSpeechService(), new TestChatAgentService(), new MockContextKeyService())
        );
    });

    test('Agent and slash command detection (useAgents: false)', async () => {
        await testAgentsAndSlashCommandsDetection({ usesAgents: false, model: {} as IChatModel });
    });

    test('Agent and slash command detection (useAgents: true)', async () => {
        await testAgentsAndSlashCommandsDetection({ usesAgents: true, model: {} as IChatModel });
    });

    async function testAgentsAndSlashCommandsDetection(options: IVoiceChatSessionOptions) {
        // Nothing to detect
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Started });
        assert.strictEqual(event?.status, SpeechToTextStatus.Started);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'Hello' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, 'Hello');
        assert.strictEqual(event?.waitingForInput, undefined);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'Hello World' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, 'Hello World');
        assert.strictEqual(event?.waitingForInput, undefined);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'Hello World' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, 'Hello World');
        assert.strictEqual(event?.waitingForInput, undefined);

        // Agent
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, 'At');

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace' : 'At workspace');
        assert.strictEqual(event?.waitingForInput, options.usesAgents);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'at workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace' : 'at workspace');
        assert.strictEqual(event?.waitingForInput, options.usesAgents);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At workspace help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At workspace help');
        assert.strictEqual(event?.waitingForInput, false);

        // Agent with punctuation
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace, help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At workspace, help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace, help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At workspace, help');
        assert.strictEqual(event?.waitingForInput, false);

        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At Workspace. help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At Workspace. help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At Workspace. help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace help' : 'At Workspace. help');
        assert.strictEqual(event?.waitingForInput, false);

        // Slash Command
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'Slash fix' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace /fix' : '/fix');
        assert.strictEqual(event?.waitingForInput, true);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'Slash fix' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@workspace /fix' : '/fix');
        assert.strictEqual(event?.waitingForInput, true);

        // Agent + Slash Command
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At code slash search help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code slash search help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At code slash search help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code slash search help');
        assert.strictEqual(event?.waitingForInput, false);

        // Agent + Slash Command with punctuation
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At code, slash search, help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code, slash search, help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At code, slash search, help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code, slash search, help');
        assert.strictEqual(event?.waitingForInput, false);

        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At code. slash, search help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code. slash, search help');
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At code. slash search, help' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, options.usesAgents ? '@vscode /search help' : 'At code. slash search, help');
        assert.strictEqual(event?.waitingForInput, false);

        // Agent not detected twice
        await createSession(options);

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace, for at workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(
            event?.text,
            options.usesAgents ? '@workspace for at workspace' : 'At workspace, for at workspace'
        );
        assert.strictEqual(event?.waitingForInput, false);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace, for at workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(
            event?.text,
            options.usesAgents ? '@workspace for at workspace' : 'At workspace, for at workspace'
        );
        assert.strictEqual(event?.waitingForInput, false);

        // Slash command detected after agent recognized
        if (options.usesAgents) {
            await createSession(options);

            emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
            assert.strictEqual(event?.text, '@workspace');
            assert.strictEqual(event?.waitingForInput, true);

            emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'slash' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
            assert.strictEqual(event?.text, 'slash');
            assert.strictEqual(event?.waitingForInput, false);

            emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'slash fix' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
            assert.strictEqual(event?.text, '/fix');
            assert.strictEqual(event?.waitingForInput, true);

            emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'slash fix' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
            assert.strictEqual(event?.text, '/fix');
            assert.strictEqual(event?.waitingForInput, true);

            await createSession(options);

            emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
            assert.strictEqual(event?.text, '@workspace');
            assert.strictEqual(event?.waitingForInput, true);

            emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'slash fix' });
            assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
            assert.strictEqual(event?.text, '/fix');
            assert.strictEqual(event?.waitingForInput, true);
        }
    }

    test('waiting for input', async () => {
        // Agent
        await createSession({ usesAgents: true, model: {} as IChatModel });

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, '@workspace');
        assert.strictEqual(event.waitingForInput, true);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, '@workspace');
        assert.strictEqual(event.waitingForInput, true);

        // Slash Command
        await createSession({ usesAgents: true, model: {} as IChatModel });

        emitter.fire({ status: SpeechToTextStatus.Recognizing, text: 'At workspace slash explain' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognizing);
        assert.strictEqual(event?.text, '@workspace /explain');
        assert.strictEqual(event.waitingForInput, true);

        emitter.fire({ status: SpeechToTextStatus.Recognized, text: 'At workspace slash explain' });
        assert.strictEqual(event?.status, SpeechToTextStatus.Recognized);
        assert.strictEqual(event?.text, '@workspace /explain');
        assert.strictEqual(event.waitingForInput, true);
    });
});
