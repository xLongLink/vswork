/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as dom from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import {
    getDictationShortcutOperation,
    registerChatSpeechToTextActions,
    runDictationShortcut,
    ToggleChatSpeechToTextAction
} from '../../../../../src/contrib/chat/browser/actions/chatSpeechToTextActions.js';
import { IChatWidget, IChatWidgetService } from '../../../../../src/contrib/chat/browser/chat.js';
import {
    ChatSpeechToTextState,
    IChatSpeechToTextService
} from '../../../../../src/contrib/chat/browser/speechToText/chatSpeechToTextService.js';
import { IDictationOnboardingService } from '../../../../../src/contrib/chat/browser/speechToText/dictationOnboarding.js';
import { ChatInputPart } from '../../../../../src/contrib/chat/browser/widget/input/chatInputPart.js';
import { ChatContextKeys } from '../../../../../src/contrib/chat/common/actions/chatContextKeys.js';

suite('Chat Speech to Text Actions', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('disables the dictation action during session preparation', () => {
        const configuration = new TestConfigurationService();
        store.add(configuration.onDidChangeConfigurationEmitter);
        const contextKeyService = store.add(new ContextKeyService(configuration));
        const preparing = ChatContextKeys.transcriptProgressActive.bindTo(contextKeyService);
        const action = new ToggleChatSpeechToTextAction();
        preparing.set(true);
        const duringPreparation = contextKeyService.contextMatchesRules(action.desc.precondition);
        preparing.set(false);
        assert.deepStrictEqual(
            { duringPreparation, afterPreparation: contextKeyService.contextMatchesRules(action.desc.precondition) },
            { duringPreparation: false, afterPreparation: true }
        );
    });

    test('dictation commands do not record into the disabled preparation input', async () => {
        store.add(registerChatSpeechToTextActions());
        const instantiationService = store.add(new TestInstantiationService());
        const widget = new (class extends mock<IChatWidget>() {
            override readonly isTranscriptProgressActive = true;
        })();
        instantiationService.stub(
            IChatWidgetService,
            new (class extends mock<IChatWidgetService>() {
                override readonly lastFocusedWidget = widget;
            })()
        );
        instantiationService.stub(IChatSpeechToTextService, new (class extends mock<IChatSpeechToTextService>() {})());
        instantiationService.stub(IKeybindingService, new (class extends mock<IKeybindingService>() {})());

        for (const commandId of [ToggleChatSpeechToTextAction.ID, 'workbench.action.chat.holdToSpeechToText']) {
            const command = CommandsRegistry.getCommand(commandId)!;
            await command.handler(instantiationService);
            await command.handler(instantiationService, { widget });
        }
    });

    test('a toolbar click focuses the clicked input; keyboard activation stays on its button', async () => {
        store.add(registerChatSpeechToTextActions());
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IChatWidgetService, new (class extends mock<IChatWidgetService>() {})());
        // Mid-transcription, so the toggle itself is a no-op and only focus is observed.
        instantiationService.stub(
            IChatSpeechToTextService,
            new (class extends mock<IChatSpeechToTextService>() {
                override readonly state = ChatSpeechToTextState.Transcribing;
                override readonly isPreparingModel = false;
            })()
        );
        instantiationService.stub(IKeybindingService, new (class extends mock<IKeybindingService>() {})());
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(
            IDictationOnboardingService,
            new (class extends mock<IDictationOnboardingService>() {})()
        );
        const inputElement = mainWindow.document.body.appendChild(dom.$('div'));
        store.add(toDisposable(() => inputElement.remove()));
        const button = inputElement.appendChild(dom.$('button'));
        let focusCount = 0;
        const widget = new (class extends mock<IChatWidget>() {
            override readonly isTranscriptProgressActive = false;
            override readonly input = new (class extends mock<ChatInputPart>() {
                override get element() {
                    return inputElement;
                }
            })();
            override readonly inputEditor = new (class extends mock<ICodeEditor>() {})();
            override focusInput(): void {
                focusCount++;
            }
        })();
        const command = CommandsRegistry.getCommand(ToggleChatSpeechToTextAction.ID)!;

        await command.handler(instantiationService, { widget });
        button.focus();
        await command.handler(instantiationService, { widget });

        assert.strictEqual(focusCount, 1);
    });

    test('resolves the dictation toggle operation', () => {
        assert.deepStrictEqual(
            [
                getDictationShortcutOperation(false, ChatSpeechToTextState.Idle, false),
                getDictationShortcutOperation(true, ChatSpeechToTextState.Recording, false),
                getDictationShortcutOperation(true, ChatSpeechToTextState.Recording, true),
                getDictationShortcutOperation(false, ChatSpeechToTextState.Transcribing, false)
            ],
            ['start', 'stop', 'cancel', undefined]
        );
    });

    test('starts dictation while first-run onboarding is shown', async () => {
        const calls: string[] = [];
        let state = ChatSpeechToTextState.Idle;
        const speechService = new (class extends mock<IChatSpeechToTextService>() {
            override get state(): ChatSpeechToTextState {
                return state;
            }
            override readonly isPreparingModel = false;
            override readonly analyserNode = new (class extends mock<AnalyserNode>() {})();
            override switchMicrophone(
                _window: Window & typeof globalThis,
                deviceId: string
            ): Promise<AnalyserNode | undefined> {
                return asPromise(() => {
                    calls.push(`switchMicrophone:${deviceId}`);
                    return this.analyserNode;
                });
            }
        })();
        const keybindingService = new (class extends mock<IKeybindingService>() {
            override enableKeybindingHoldMode(): Promise<void> | undefined {
                return undefined;
            }
        })();
        const onboardingService = new (class extends mock<IDictationOnboardingService>() {
            override showIfNeeded(): boolean {
                calls.push('showIfNeeded');
                return true;
            }
            override refreshMicrophones(
                analyserNode?: AnalyserNode,
                switchMicrophone?: (deviceId: string) => Promise<AnalyserNode | undefined>
            ): void {
                calls.push(`refreshMicrophones:${analyserNode === speechService.analyserNode}`);
                void switchMicrophone?.('mic-b');
            }
        })();
        const editor = new (class extends mock<ICodeEditor>() {
            override getDomNode(): HTMLElement {
                return mainWindow.document.body;
            }
        })();

        await runDictationShortcut(
            { speechService, keybindingService, logService: new NullLogService(), onboardingService },
            'test.dictation',
            editor,
            () =>
                asPromise(() => {
                    calls.push('startDictation');
                    state = ChatSpeechToTextState.Recording;
                })
        );

        assert.deepStrictEqual(calls, [
            'showIfNeeded',
            'startDictation',
            'refreshMicrophones:true',
            'switchMicrophone:mic-b'
        ]);
    });
});
