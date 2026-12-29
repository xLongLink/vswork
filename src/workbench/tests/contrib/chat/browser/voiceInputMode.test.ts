/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import * as dom from '@vswork/core/browser/dom.js';
import { EventType as TouchEventType, Gesture } from '@vswork/core/browser/touch.js';
import { Action } from '@vswork/core/common/actions.js';
import { asPromise } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IAccessibilityService } from '@vswork/platform/accessibility/common/accessibility.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyExpression, ContextKeyValue } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '@vswork/platform/contextview/browser/contextView.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { TestAccessibilityService } from '@vswork/platform/tests/accessibility/common/testAccessibilityService.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import {
    MockContextKeyService,
    MockKeybindingService
} from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import sinon from 'sinon';

import {
    AGENTS_VOICE_CONNECTED,
    AGENTS_VOICE_ENTITLED,
    AGENTS_VOICE_TOGGLE_MUTE_COMMAND_ID
} from '../../../../src/contrib/agentsVoice/common/agentsVoice.js';
import { createChatInputToolbarContext } from '../../../../src/contrib/chat/browser/actions/chatExecuteActions.js';
import { IChatWidget } from '../../../../src/contrib/chat/browser/chat.js';
import {
    ChatSpeechToTextState,
    IChatSpeechToTextService
} from '../../../../src/contrib/chat/browser/speechToText/chatSpeechToTextService.js';
import { IMicCaptureService } from '../../../../src/contrib/chat/browser/voiceClient/micCaptureService.js';
import { ITtsPlaybackService } from '../../../../src/contrib/chat/browser/voiceClient/ttsPlaybackService.js';
import { IVoiceSessionController } from '../../../../src/contrib/chat/browser/voiceClient/voiceSessionController.js';
import {
    IVoiceInputModeService,
    VoiceInputModeService
} from '../../../../src/contrib/chat/browser/voiceInputMode/voiceInputMode.js';
import {
    IVoiceInputModePillOptions,
    VoiceInputModeActionViewItem
} from '../../../../src/contrib/chat/browser/voiceInputMode/voiceInputModeActionViewItem.js';
import {
    SegmentedVoiceInputModePillActive,
    SegmentedVoiceInputModePillInactive
} from '../../../../src/contrib/chat/browser/voiceInputMode/voiceInputModeContextKeys.js';
import { ChatInputPart } from '../../../../src/contrib/chat/browser/widget/input/chatInputPart.js';
import { ChatContextKeys } from '../../../../src/contrib/chat/common/actions/chatContextKeys.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';

suite('VoiceInputModeService', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function createDictationService(configured: boolean): IChatSpeechToTextService {
        return {
            onDidChangeState: store.add(new Emitter<ChatSpeechToTextState>()).event,
            get state() {
                return ChatSpeechToTextState.Idle;
            },
            get isConfigured() {
                return configured;
            }
        } as IChatSpeechToTextService;
    }

    function createService(
        options: {
            voiceEnabled?: boolean;
            voiceButtonShown?: boolean;
            dictationConfigured?: boolean;
            dictationButtonShown?: boolean;
        } = {}
    ) {
        const storageService = store.add(new TestStorageService());
        const configurationService = new TestConfigurationService();
        void configurationService.setUserConfiguration('agents.voice.enabled', options.voiceEnabled ?? false);
        void configurationService.setUserConfiguration('agents.voice.showButton', options.voiceButtonShown ?? true);
        void configurationService.setUserConfiguration('dictation.showButton', options.dictationButtonShown ?? true);
        const contextKeyService = new MockContextKeyService();
        ChatContextKeys.enabled.bindTo(contextKeyService).set(true);
        AGENTS_VOICE_ENTITLED.bindTo(contextKeyService).set(true);
        const dictationService = createDictationService(options.dictationConfigured ?? false);
        const service = store.add(
            new VoiceInputModeService(storageService, configurationService, contextKeyService, dictationService)
        );
        return { service, contextKeyService };
    }

    test('defaults to voice and mirrors selection into the context key', () => {
        const { service, contextKeyService } = createService();
        assert.strictEqual(service.selectedMode.get(), 'voice');
        assert.strictEqual(contextKeyService.getContextKeyValue('chatVoiceInputMode'), 'voice');

        service.setSelectedMode('dictation');
        assert.strictEqual(service.selectedMode.get(), 'dictation');
        assert.strictEqual(contextKeyService.getContextKeyValue('chatVoiceInputMode'), 'dictation');
    });

    test('reflects mode availability from config and dictation service', () => {
        const { service } = createService({ voiceEnabled: true, dictationConfigured: true });
        assert.deepStrictEqual(
            { voice: service.voiceAvailable.get(), dictation: service.dictationAvailable.get() },
            { voice: true, dictation: true }
        );

        const { service: unavailable } = createService({ voiceEnabled: false, dictationConfigured: false });
        assert.deepStrictEqual(
            { voice: unavailable.voiceAvailable.get(), dictation: unavailable.dictationAvailable.get() },
            { voice: false, dictation: false }
        );
    });

    test('excludes hidden controls from mode availability', () => {
        const { service } = createService({
            voiceEnabled: true,
            voiceButtonShown: false,
            dictationConfigured: true,
            dictationButtonShown: false
        });

        assert.deepStrictEqual(
            { voice: service.voiceAvailable.get(), dictation: service.dictationAvailable.get() },
            { voice: false, dictation: false }
        );
    });

    test('shows the segmented pill only when it has multiple active controls', () => {
        const values: Record<string, ContextKeyValue> = {
            [ChatContextKeys.enabled.key]: true,
            [AGENTS_VOICE_ENTITLED.key]: true,
            [ChatContextKeys.speechToTextConfigured.key]: true,
            'config.agents.voice.enabled': true,
            'config.agents.voice.showButton': true,
            'config.dictation.showButton': true,
            'config.agents.voice.handsFree': true,
            [AGENTS_VOICE_CONNECTED.key]: false
        };
        const matches = (expression: ContextKeyExpression) =>
            expression.evaluate({
                getValue: <T extends ContextKeyValue = ContextKeyValue>(key: string) => values[key] as T
            });

        assert.strictEqual(matches(SegmentedVoiceInputModePillActive), true);
        assert.strictEqual(matches(SegmentedVoiceInputModePillInactive), false);

        values[ChatContextKeys.speechToTextConfigured.key] = false;
        assert.strictEqual(matches(SegmentedVoiceInputModePillActive), false);
        assert.strictEqual(matches(SegmentedVoiceInputModePillInactive), true);

        values[AGENTS_VOICE_CONNECTED.key] = true;
        assert.strictEqual(matches(SegmentedVoiceInputModePillActive), true);
        assert.strictEqual(matches(SegmentedVoiceInputModePillInactive), false);
    });

    test('standalone controls remain the inverse of the pill with unset settings and BYOK voice', () => {
        const cases: { overrides: Record<string, ContextKeyValue>; pill: boolean }[] = [
            { overrides: {}, pill: true },
            { overrides: { [ChatContextKeys.enabled.key]: false }, pill: false },
            { overrides: { [AGENTS_VOICE_ENTITLED.key]: false }, pill: false },
            {
                overrides: {
                    [AGENTS_VOICE_ENTITLED.key]: false,
                    'config.agents.voice.useBYOKVoiceModel': 'provider/model'
                },
                pill: true
            },
            {
                overrides: { [AGENTS_VOICE_ENTITLED.key]: false, 'config.agents.voice.useBYOKVoiceModel': ' \t' },
                pill: false
            },
            { overrides: { 'config.agents.voice.enabled': false }, pill: false },
            { overrides: { 'config.agents.voice.enabled': undefined }, pill: false },
            { overrides: { 'config.agents.voice.showButton': false }, pill: false },
            { overrides: { 'config.agents.voice.showButton': undefined }, pill: false },
            { overrides: { 'config.dictation.showButton': false }, pill: false },
            { overrides: { 'config.dictation.showButton': undefined }, pill: false },
            { overrides: { [ChatContextKeys.speechToTextConfigured.key]: false }, pill: false },
            {
                overrides: { [AGENTS_VOICE_CONNECTED.key]: true, [ChatContextKeys.speechToTextConfigured.key]: false },
                pill: true
            },
            { overrides: { [AGENTS_VOICE_CONNECTED.key]: true, 'config.dictation.showButton': false }, pill: true },
            { overrides: { [AGENTS_VOICE_CONNECTED.key]: true, 'config.agents.voice.showButton': false }, pill: false }
        ];

        assert.deepStrictEqual(
            cases.map(({ overrides }) => {
                const values: Record<string, ContextKeyValue> = {
                    [ChatContextKeys.enabled.key]: true,
                    [AGENTS_VOICE_ENTITLED.key]: true,
                    [ChatContextKeys.speechToTextConfigured.key]: true,
                    'config.agents.voice.enabled': true,
                    'config.agents.voice.showButton': true,
                    'config.dictation.showButton': true,
                    'config.agents.voice.useBYOKVoiceModel': '',
                    ...overrides
                };
                const context = {
                    getValue: <T extends ContextKeyValue = ContextKeyValue>(key: string) => values[key] as T
                };
                return {
                    pill: SegmentedVoiceInputModePillActive.evaluate(context),
                    standalone: SegmentedVoiceInputModePillInactive.evaluate(context)
                };
            }),
            cases.map(({ pill }) => ({ pill, standalone: !pill }))
        );
    });
});

suite('VoiceInputModeActionViewItem', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    teardown(() => sinon.restore());

    function createPill(
        options?: IVoiceInputModePillOptions,
        commandService = upcastPartial<ICommandService>({ executeCommand: () => Promise.resolve(undefined) })
    ) {
        const selectedMode = observableValue<'dictation' | 'voice'>('selectedMode', 'voice');
        const voiceInputModeService = upcastPartial<IVoiceInputModeService>({
            selectedMode,
            voiceAvailable: observableValue('voiceAvailable', true),
            dictationAvailable: observableValue('dictationAvailable', true),
            handsFree: observableValue('handsFree', true),
            simulatedVoiceState: observableValue('simulatedVoiceState', undefined),
            simulatedHandsFree: observableValue('simulatedHandsFree', undefined),
            simulatedVersion: observableValue('simulatedVersion', undefined),
            simulatedHover: observableValue('simulatedHover', false),
            setSelectedMode: (mode) => selectedMode.set(mode, undefined)
        });
        const isConnected = observableValue('isConnected', true);
        const isMuted = observableValue('isMuted', false);
        const events: string[] = [];
        let contextMenuActionIds: string[] = [];
        const voiceSessionController = upcastPartial<IVoiceSessionController>({
            isConnected,
            isConnecting: observableValue('isConnecting', false),
            isReconnecting: observableValue('isReconnecting', false),
            isMuted,
            voiceState: observableValue('voiceState', 'idle'),
            disconnect: () => events.push('disconnect'),
            setMuted: () => events.push('mute'),
            setTargetSession: (resource) => events.push(`target:${String(resource)}`),
            setDraftTarget: () => events.push('draft'),
            activateSession: (resource) => events.push(`activate:${String(resource)}`),
            connect: () =>
                asPromise(() => {
                    events.push('connect');
                    isConnected.set(true, undefined);
                })
        });
        const chatSpeechToTextService = upcastPartial<IChatSpeechToTextService>({
            onDidChangeState: Event.None,
            onDidChangePreparingModel: Event.None,
            onDidChangeDownloadingModel: Event.None,
            state: ChatSpeechToTextState.Idle,
            currentSurface: undefined,
            isPreparingModel: false,
            isDownloadingModel: false
        });
        const action = store.add(new Action('voiceInputMode', 'Voice Input Mode'));
        const viewItem = store.add(
            new VoiceInputModeActionViewItem(
                action,
                options,
                voiceInputModeService,
                voiceSessionController,
                commandService,
                new TestConfigurationService(),
                new MockKeybindingService() as IKeybindingService,
                upcastPartial<IContextMenuService>({
                    showContextMenu: (delegate) => {
                        contextMenuActionIds = delegate.getActions!().map((action) => action.id);
                    }
                }),
                NullHoverService,
                upcastPartial<IMicCaptureService>({ analyserNode: undefined }),
                upcastPartial<ITtsPlaybackService>({ analyserNode: undefined }),
                chatSpeechToTextService,
                new TestAccessibilityService() as IAccessibilityService,
                new TestThemeService() as IThemeService
            )
        );
        const container = dom.append(document.body, dom.$('.action-item'));
        store.add({ dispose: () => container.remove() });
        viewItem.render(container);
        return {
            container,
            viewItem,
            isConnected,
            events,
            get contextMenuActionIds() {
                return contextMenuActionIds;
            }
        };
    }

    for (const activation of ['click', 'Enter', 'Space']) {
        test(`dictation and voice use the owning toolbar, not the focused input (${activation})`, async () => {
            const commands: { id: string; args: unknown[] }[] = [];
            const commandService = upcastPartial<ICommandService>({
                executeCommand: <T>(id: string, ...args: unknown[]): Promise<T> =>
                    asPromise(() => {
                        commands.push({ id, args });
                        return 'vscode-chat:/focused' as T;
                    })
            });
            const ownsVoice = observableValue('ownsVoice', false);
            const pill = createPill({ isVoiceActive: ownsVoice }, commandService);
            pill.isConnected.set(false, undefined);
            let resource = URI.parse('vscode-chat:/clicked');
            const widget = upcastPartial<IChatWidget>({
                resolveVoiceTarget: () => resource,
                input: upcastPartial<ChatInputPart>({ element: pill.container }),
                focusInput: () => pill.events.push('focus')
            });
            const context = createChatInputToolbarContext(widget);
            pill.viewItem.setActionContext(context);
            const activate = async (selector: string) => {
                const button = pill.container.querySelector<HTMLButtonElement>(selector)!;
                if (activation === 'click') {
                    button.click();
                } else {
                    button.focus();
                    for (const type of ['keydown', 'keyup']) {
                        button.dispatchEvent(
                            new KeyboardEvent(type, { bubbles: true, keyCode: activation === 'Enter' ? 13 : 32 })
                        );
                    }
                }
                await Promise.resolve();
            };

            await activate('.dictation');
            await activate('.voice');
            // A reused input resolves its current model, including while voice is already connected elsewhere.
            resource = URI.parse('vscode-chat:/rebound');
            await activate('.voice');
            ownsVoice.set(true, undefined);
            await activate('.voice');

            // A click leaves focus outside the input and moves it there after retargeting;
            // keyboard activation is already inside. Dictation's command focuses on its own.
            const focus = activation === 'click' ? ['focus'] : [];
            assert.deepStrictEqual(
                { commands, events: pill.events },
                {
                    commands: [{ id: 'workbench.action.chat.toggleSpeechToText', args: [context] }],
                    events: [
                        'target:vscode-chat:/clicked',
                        'activate:vscode-chat:/clicked',
                        ...focus,
                        'connect',
                        'target:vscode-chat:/rebound',
                        'activate:vscode-chat:/rebound',
                        ...focus,
                        'disconnect'
                    ]
                }
            );
        });
    }

    test('touch activates Voice power and mute exactly once and context menus configure the current action', () => {
        const ignoredTargets = new Set<HTMLElement>();
        sinon.stub(Gesture, 'ignoreTarget').callsFake((element) => {
            ignoredTargets.add(element);
            return { dispose: () => ignoredTargets.delete(element) };
        });
        sinon.stub(Gesture, 'addTarget').callsFake((element) =>
            dom.addDisposableListener(element, 'touchend', (event) => {
                const target = event.target;
                if (
                    target instanceof Node &&
                    [...ignoredTargets].some((ignoredTarget) => ignoredTarget.contains(target))
                ) {
                    return;
                }
                element.dispatchEvent(new CustomEvent(TouchEventType.Tap));
                event.preventDefault();
            })
        );
        const pill = createPill();
        const { container, isConnected } = pill;
        // The fake touch events below must not reach a global `Gesture` instance that other tests may have created
        store.add(dom.addDisposableListener(container, 'touchend', (event) => event.stopPropagation()));

        const touch = (selector: string) => {
            const button = container.querySelector<HTMLButtonElement>(selector)!;
            const touchEnd = new (dom.getWindow(button).Event)('touchend', { bubbles: true, cancelable: true });
            button.dispatchEvent(touchEnd);
            if (!touchEnd.defaultPrevented) {
                button.click();
            }
        };
        const configureKeybindingAction = (selector: string) => {
            container
                .querySelector<HTMLButtonElement>(selector)!
                .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            return pill.contextMenuActionIds[0];
        };

        const connectedVoiceAction = configureKeybindingAction('.chat-voice-input-mode-cell.voice');
        const listenAction = configureKeybindingAction('.chat-voice-input-mode-cell.listen');
        const muteAction = configureKeybindingAction('.chat-voice-input-mode-cell.mute');
        isConnected.set(false, undefined);
        const disconnectedVoiceAction = configureKeybindingAction('.chat-voice-input-mode-cell.voice');
        isConnected.set(true, undefined);

        touch('.chat-voice-input-mode-cell.voice');
        touch('.chat-voice-input-mode-cell.mute');

        assert.deepStrictEqual(
            { events: pill.events, connectedVoiceAction, disconnectedVoiceAction, listenAction, muteAction },
            {
                events: ['disconnect', 'mute'],
                connectedVoiceAction: 'configureKeybinding/agentsVoice.disconnect',
                disconnectedVoiceAction: 'configureKeybinding/agentsVoice.startVoiceInChat',
                listenAction: 'configureKeybinding/workbench.action.chat.voiceInputMode.holdToTalk',
                muteAction: `configureKeybinding/${AGENTS_VOICE_TOGGLE_MUTE_COMMAND_ID}`
            }
        );
    });
});
