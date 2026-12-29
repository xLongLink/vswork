/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IAgentHostEnablementService } from '@vswork/agents/common/agentHostEnablementService.js';
import * as dom from '@vswork/core/browser/dom.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { MenuItemAction, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IActionListDelegate, IActionListItem } from '@vswork/platform/actionWidget/browser/actionList.js';
import { IActionWidgetService } from '@vswork/platform/actionWidget/browser/actionWidget.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import {
    IManagedSettingsService,
    NullManagedSettingsService
} from '@vswork/platform/policy/common/copilotManagedSettings.js';
import { InMemoryStorageService, IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockKeybindingService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IsSessionsWindowContext } from '../../../../../../src/common/contextkeys.js';
import { OpenDelegationPickerAction } from '../../../../../../src/contrib/chat/browser/actions/chatExecuteActions.js';
import {
    AgentSessionProviders,
    AgentSessionTarget
} from '../../../../../../src/contrib/chat/browser/agentSessions/agentSessions.js';
import { IChatWidget, IChatWidgetService } from '../../../../../../src/contrib/chat/browser/chat.js';
import { IChatHarnessSwitchFeedbackSurveyService } from '../../../../../../src/contrib/chat/browser/feedbackSurvey/chatHarnessSwitchFeedbackSurveyService.js';
import { ChatInputPart } from '../../../../../../src/contrib/chat/browser/widget/input/chatInputPart.js';
import { DelegationSessionPickerActionItem } from '../../../../../../src/contrib/chat/browser/widget/input/delegationSessionPickerActionItem.js';
import { ChatContextKeys } from '../../../../../../src/contrib/chat/common/actions/chatContextKeys.js';
import {
    IChatSessionsService,
    ResolvedChatSessionsExtensionPoint
} from '../../../../../../src/contrib/chat/common/chatSessionsService.js';
import { ILanguageModelsService } from '../../../../../../src/contrib/chat/common/languageModels.js';
import { ILocalChatAvailabilityService } from '../../../../../../src/contrib/chat/common/localChatAvailability.js';
import { ISCMService } from '../../../../../../src/contrib/scm/common/scm.js';
import { IChatEntitlementService } from '../../../../../../src/services/chat/common/chatEntitlementService.js';
import { TestChatEntitlementService, TestContextService } from '../../../../../common/workbenchTestServices.js';

class TestDelegationSessionPickerActionItem extends DelegationSessionPickerActionItem {
    override getTooltip(): string {
        return super.getTooltip();
    }
}

suite('DelegationSessionPickerActionItem', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const harnesses = [
        { type: AgentSessionProviders.AgentHostCopilot, label: 'Copilot', icon: Codicon.copilot },
        { type: AgentSessionProviders.AgentHostClaude, label: 'Claude', icon: Codicon.claude },
        { type: AgentSessionProviders.AgentHostCodex, label: 'Codex', icon: Codicon.openai },
        { type: 'remote-test-host-copilot', label: 'Copilot (Test Host)', icon: Codicon.copilot }
    ];
    const contributions: ResolvedChatSessionsExtensionPoint[] = harnesses.map((harness) => ({
        type: harness.type,
        name: harness.type,
        displayName: harness.label,
        description: '',
        icon: harness.icon,
        canDelegate: true,
        supportsDelegation: false
    }));

    function createPicker(
        sessionType: AgentSessionTarget,
        isSessionsWindow = false,
        initialContributions = contributions
    ) {
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IManagedSettingsService, new NullManagedSettingsService());
        const configurationService = new TestConfigurationService();
        const contextKeyService = store.add(new ContextKeyService(configurationService));
        const availabilityChanged = store.add(new Emitter<void>());
        const activeProviderChanged = store.add(new Emitter<AgentSessionTarget>());
        const registeredContributions = [...initialContributions];
        let activeProvider = sessionType;
        let pendingTarget: AgentSessionTarget | undefined;
        let showCount = 0;
        let labels: (string | undefined)[] = [];
        let selectItem: (label: string) => void = () => assert.fail('Picker has not opened');

        const chatSessionsService = new (class extends mock<IChatSessionsService>() {
            override readonly onDidChangeAvailability = availabilityChanged.event;
            override getAllChatSessionContributions() {
                return registeredContributions;
            }
            override getChatSessionContribution(type: string) {
                return registeredContributions.find((contribution) => contribution.type === type);
            }
            override supportsDelegationForSessionType(type: string) {
                return this.getChatSessionContribution(type)?.supportsDelegation !== false;
            }
            override requiresCopilotSignInForSessionType() {
                return false;
            }
            override supportsAutoModelForSessionType() {
                return true;
            }
            override requiresCustomModelsForSessionType() {
                return false;
            }
        })();
        const actionWidgetService = new (class extends mock<IActionWidgetService>() {
            override show<T>(
                _user: string,
                _supportsPreview: boolean,
                items: readonly IActionListItem<T>[],
                delegate: IActionListDelegate<T>
            ): void {
                showCount++;
                labels = items.map((item) => item.label);
                selectItem = (label) => {
                    const item = items.find((item) => item.label === label);
                    assert.ok(item?.item);
                    assert.strictEqual(item.disabled, false);
                    delegate.onSelect(item.item);
                };
            }
            override hide(): void {}
        })();

        ChatContextKeys.enabled.bindTo(contextKeyService).set(true);
        ChatContextKeys.chatSessionIsEmpty.bindTo(contextKeyService).set(false);
        ChatContextKeys.agentSessionType.bindTo(contextKeyService).set(sessionType);
        ChatContextKeys.chatSessionSupportsDelegation
            .bindTo(contextKeyService)
            .set(chatSessionsService.supportsDelegationForSessionType(sessionType));
        IsSessionsWindowContext.bindTo(contextKeyService).set(isSessionsWindow);

        instantiationService.stub(IConfigurationService, configurationService);
        instantiationService.stub(IContextKeyService, contextKeyService);
        instantiationService.stub(IChatSessionsService, chatSessionsService);
        instantiationService.stub(IActionWidgetService, actionWidgetService);
        instantiationService.stub(IKeybindingService, new MockKeybindingService());
        instantiationService.stub(ICommandService, new (class extends mock<ICommandService>() {})());
        instantiationService.stub(IOpenerService, new (class extends mock<IOpenerService>() {})());
        instantiationService.stub(ITelemetryService, NullTelemetryService);
        instantiationService.stub(IStorageService, store.add(new InMemoryStorageService()));
        instantiationService.stub(IWorkspaceContextService, new TestContextService());
        instantiationService.stub(IChatEntitlementService, new TestChatEntitlementService());
        instantiationService.stub(IAgentHostEnablementService, {
            _serviceBrand: undefined,
            enabled: constObservable(true),
            managedSandboxEnforced: constObservable(false),
            managedSandboxAllowsBypass: constObservable(false)
        });
        instantiationService.stub(
            ILocalChatAvailabilityService,
            upcastPartial<ILocalChatAvailabilityService>({ hidden: constObservable(false) })
        );
        instantiationService.stub(
            ILanguageModelsService,
            new (class extends mock<ILanguageModelsService>() {
                override getLanguageModelIds() {
                    return [];
                }
            })()
        );
        instantiationService.stub(
            ISCMService,
            new (class extends mock<ISCMService>() {
                override readonly repositories = [];
            })()
        );
        instantiationService.stub(IChatHarnessSwitchFeedbackSurveyService, { prompt: () => {} });

        const action = instantiationService.createInstance(
            MenuItemAction,
            new OpenDelegationPickerAction().desc,
            undefined,
            undefined,
            undefined,
            undefined
        );
        const compact = observableValue('compact', false);
        const picker = store.add(
            instantiationService.createInstance(
                TestDelegationSessionPickerActionItem,
                action,
                'editor',
                {
                    getActiveSessionProvider: () => activeProvider,
                    getPendingDelegationTarget: () => pendingTarget,
                    setPendingDelegationTarget: (target) => {
                        pendingTarget = target;
                    },
                    onDidChangeActiveSessionProvider: activeProviderChanged.event
                },
                { compact },
                URI.parse('vscode-chat-input://input-1')
            )
        );
        const container = dom.append(document.body, dom.$('.action-item'));
        store.add(toDisposable(() => container.remove()));
        picker.render(container);
        const element = container.querySelector<HTMLElement>('.action-label');
        assert.ok(element);

        return {
            picker,
            element,
            container,
            compact,
            instantiationService,
            getShowCount: () => showCount,
            getPendingTarget: () => pendingTarget,
            getLabels: () => labels,
            selectItem: (label: string) => selectItem(label),
            setActiveProvider: (provider: AgentSessionTarget) => {
                activeProvider = provider;
                activeProviderChanged.fire(provider);
            },
            registerContribution: (contribution: ResolvedChatSessionsExtensionPoint) => {
                registeredContributions.push(contribution);
                availabilityChanged.fire();
            }
        };
    }

    for (const harness of harnesses) {
        test(`shows ${harness.label} disabled without a tooltip in the editor window`, () => {
            const { picker, element, container, getShowCount, getPendingTarget } = createPicker(harness.type);
            element.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
            element.click();
            for (const [key, keyCode] of [
                ['Enter', 13],
                [' ', 32]
            ] as const) {
                element.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true }));
            }
            picker.show();
            picker.setFocusable(true);

            assert.deepStrictEqual(
                {
                    label: element.textContent,
                    ariaLabel: element.ariaLabel,
                    ariaDisabled: element.getAttribute('aria-disabled'),
                    expanded: element.getAttribute('aria-expanded'),
                    tabIndex: element.tabIndex,
                    disabledStyle: container.classList.contains('disabled'),
                    enabled: picker.isEnabled(),
                    tooltip: picker.getTooltip(),
                    showCount: getShowCount(),
                    pendingTarget: getPendingTarget()
                },
                {
                    label: harness.label,
                    ariaLabel: harness.label,
                    ariaDisabled: 'true',
                    expanded: 'false',
                    tabIndex: -1,
                    disabledStyle: true,
                    enabled: false,
                    tooltip: '',
                    showCount: 0,
                    pendingTarget: undefined
                }
            );
        });
    }

    test('stays disabled before registration and refreshes the remote harness label when metadata arrives', () => {
        const remote = contributions[3];
        const { picker, element, registerContribution } = createPicker(remote.type, false, []);
        const before = { label: element.textContent, enabled: picker.isEnabled() };
        registerContribution(remote);

        assert.deepStrictEqual(
            {
                before,
                after: {
                    label: element.textContent,
                    ariaLabel: element.ariaLabel,
                    enabled: picker.isEnabled(),
                    tooltip: picker.getTooltip()
                }
            },
            {
                before: { label: remote.type, enabled: false },
                after: { label: remote.displayName, ariaLabel: remote.displayName, enabled: false, tooltip: '' }
            }
        );
    });

    test('keeps the current harness identifiable when compact or when the active session changes', () => {
        const { picker, element, compact, setActiveProvider } = createPicker(AgentSessionProviders.AgentHostCopilot);
        setActiveProvider(AgentSessionProviders.AgentHostClaude);
        compact.set(true, undefined);
        assert.deepStrictEqual(
            {
                text: element.textContent,
                ariaLabel: element.ariaLabel,
                ariaDisabled: element.getAttribute('aria-disabled'),
                tooltip: picker.getTooltip()
            },
            { text: '', ariaLabel: 'Claude', ariaDisabled: 'true', tooltip: '' }
        );
    });

    test('blocks the registered command and overflow opening for Agent Host sessions', async () => {
        const { picker, container, instantiationService, getShowCount } = createPicker(
            AgentSessionProviders.AgentHostCopilot
        );
        store.add(registerAction2(OpenDelegationPickerAction));
        instantiationService.stub(
            IChatWidgetService,
            new (class extends mock<IChatWidgetService>() {
                override readonly lastFocusedWidget = new (class extends mock<IChatWidget>() {
                    override readonly input = new (class extends mock<ChatInputPart>() {
                        override openDelegationPicker() {
                            picker.show();
                        }
                    })();
                })();
            })()
        );
        const command = CommandsRegistry.getCommand(OpenDelegationPickerAction.ID);
        assert.ok(command);
        await instantiationService.invokeFunction((accessor) => command.handler(accessor));
        picker.show(container);
        assert.strictEqual(getShowCount(), 0);
    });

    test('preserves delegation from Local to Cloud', () => {
        const { picker, element, selectItem, getPendingTarget } = createPicker(AgentSessionProviders.Local, false, [
            ...contributions,
            {
                type: AgentSessionProviders.Cloud,
                name: 'cloud',
                displayName: 'Cloud',
                description: '',
                icon: Codicon.cloud,
                canDelegate: true
            }
        ]);
        picker.show();
        selectItem('Cloud');
        assert.deepStrictEqual(
            {
                enabled: picker.isEnabled(),
                label: element.textContent,
                ariaDisabled: element.getAttribute('aria-disabled'),
                tooltip: picker.getTooltip(),
                pendingTarget: getPendingTarget()
            },
            {
                enabled: true,
                label: 'Cloud',
                ariaDisabled: 'false',
                tooltip: 'Delegate Session',
                pendingTarget: AgentSessionProviders.Cloud
            }
        );
    });

    test('excludes Agent Host targets when delegating from Local', () => {
        const { picker, getLabels } = createPicker(AgentSessionProviders.Local);
        picker.show();
        const labels = getLabels();
        assert.ok(labels.includes('Local'));
        assert.deepStrictEqual(
            harnesses.filter((harness) => labels.includes(harness.label)),
            []
        );
    });
});
