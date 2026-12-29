/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise } from '@vswork/core/common/async.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { IChatWidget, IChatWidgetService } from '../../../../src/contrib/chat/browser/chat.js';
import { IVoiceSessionController } from '../../../../src/contrib/chat/browser/voiceClient/voiceSessionController.js';
import { ChatInputPart } from '../../../../src/contrib/chat/browser/widget/input/chatInputPart.js';
import { IWorkbenchEnvironmentService } from '../../../../src/services/environment/common/environmentService.js';
import { workbenchInstantiationService } from '../../../browser/workbenchTestServices.js';
import '../../../../src/contrib/agentsVoice/browser/agentsVoice.contribution.js';

suite('Voice Mode input ownership', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const source of [
        'toolbar',
        'keybinding',
        'agents-chat',
        'agents-draft',
        'agents-keybinding',
        'agents-draft-keybinding'
    ]) {
        test(`starts Voice Mode in the originating input (${source})`, async () => {
            const targets: string[] = [];
            const commands: string[] = [];
            const windowIsAgents = source.startsWith('agents-');
            const service = store.add(workbenchInstantiationService(undefined, store));
            const contextWidget = new (class extends mock<IChatWidget>() {
                override readonly viewModel = new (class extends mock<NonNullable<IChatWidget['viewModel']>>() {
                    override readonly sessionResource = URI.parse('vscode-chat:/editor');
                })();
                override readonly input = new (class extends mock<ChatInputPart>() {
                    override get element() {
                        return document.createElement('div');
                    }
                })();
                override resolveVoiceTarget() {
                    return source === 'agents-draft'
                        ? URI.parse('sessions-voice://new-chat/composer')
                        : this.viewModel.sessionResource;
                }
                override focusInput(): void {
                    targets.push('focus');
                }
            })();
            const focusedWidget = new (class extends mock<IChatWidget>() {
                override readonly viewModel = new (class extends mock<NonNullable<IChatWidget['viewModel']>>() {
                    override readonly sessionResource = URI.parse('vscode-chat:/focused');
                })();
                override resolveVoiceTarget() {
                    return this.viewModel.sessionResource;
                }
            })();
            service.stub(
                IWorkbenchEnvironmentService,
                new (class extends mock<IWorkbenchEnvironmentService>() {
                    override readonly isSessionsWindow = windowIsAgents;
                })()
            );
            service.stub(
                IChatWidgetService,
                new (class extends mock<IChatWidgetService>() {
                    override readonly lastFocusedWidget = focusedWidget;
                })()
            );
            service.stub(
                IConfigurationService,
                new TestConfigurationService({ agents: { voice: { handsFree: false } } })
            );
            service.stub(
                IKeybindingService,
                new (class extends mock<IKeybindingService>() {
                    override enableKeybindingHoldMode() {
                        return undefined;
                    }
                })()
            );
            service.stub(
                ICommandService,
                new (class extends mock<ICommandService>() {
                    override executeCommand<T>(id: string): Promise<T> {
                        return asPromise(() => {
                            commands.push(id);
                            return (
                                source === 'agents-draft-keybinding'
                                    ? 'sessions-voice://new-chat/composer'
                                    : 'agent-host-copilotcli:/agents'
                            ) as T;
                        });
                    }
                })()
            );
            service.stub(
                IVoiceSessionController,
                new (class extends mock<IVoiceSessionController>() {
                    override readonly isConnected = constObservable(false);
                    override setActiveWindow(): void {}
                    override setTargetSession(resource: URI): void {
                        targets.push(resource.toString());
                    }
                    override setDraftTarget(): void {
                        targets.push('draft');
                    }
                    override activateSession(): void {}
                    override connect(): Promise<void> {
                        return asPromise(() => {
                            targets.push('connect');
                        });
                    }
                })()
            );
            const command = CommandsRegistry.getCommand('agentsVoice.startVoiceInChat');
            assert.ok(command);
            await service.invokeFunction((accessor) =>
                command.handler(accessor, source.endsWith('keybinding') ? undefined : { widget: contextWidget })
            );
            // A toolbar press focuses its input after retargeting; a keybinding leaves focus alone.
            assert.deepStrictEqual(
                { targets, commands },
                {
                    targets: [
                        source === 'toolbar' || source === 'agents-chat'
                            ? 'vscode-chat:/editor'
                            : source === 'keybinding'
                              ? 'vscode-chat:/focused'
                              : source.includes('draft')
                                ? 'draft'
                                : 'agent-host-copilotcli:/agents',
                        ...(source.endsWith('keybinding') ? [] : ['focus']),
                        'connect'
                    ],
                    commands: windowIsAgents && source.endsWith('keybinding') ? ['_chat.voice.getCurrentSession'] : []
                }
            );
        });
    }
});
