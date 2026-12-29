/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { Event } from '@vswork/core/common/event.js';
import { decodeKeybinding } from '@vswork/core/common/keybindings.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { OS } from '@vswork/core/common/platform.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { isIMenuItem, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { KeybindingsRegistry } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';
import { IsSessionsWindowContext } from '@vswork/workbench/common/contextkeys.js';
import { IChatPetService } from '@vswork/workbench/contrib/chat/browser/chatPetService.js';
import { IChatPhoneInputPresenter } from '@vswork/workbench/contrib/chat/browser/widget/input/chatPhoneInputPresenter.js';
import { ModelPickerActionItem } from '@vswork/workbench/contrib/chat/browser/widget/input/modelPicker/modelPickerActionItem.js';
import {
    ModelComparisonAvailableContext,
    ModelComparisonPickerFocusedContext
} from '@vswork/workbench/contrib/chat/browser/widget/input/modelPicker/modelPickerComparison.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import { IChatSessionsService } from '@vswork/workbench/contrib/chat/common/chatSessionsService.js';
import { ILanguageModelChatMetadataAndIdentifier } from '@vswork/workbench/contrib/chat/common/languageModels.js';
import { ModelPicker, ModelPickerActionViewItem } from '@vswork/workbench/contrib/sessions/browser/chat/modelPicker.js';
import {
    INewChatModelPickerService,
    NewChatModelPickerService
} from '@vswork/workbench/contrib/sessions/browser/chat/newChatModelPicker.js';
import {
    createModelSelectionState,
    EMPTY_MODEL_SELECTION_STATE,
    hasSelectableModel,
    hasSendableModelSelection,
    normalizeModelPickerOptions
} from '@vswork/workbench/contrib/sessions/browser/chat/sessionModelPickerState.js';
import { ISessionModelSelection } from '@vswork/workbench/contrib/sessions/browser/chat/sessionModelSelection.js';
import { Menus } from '@vswork/workbench/contrib/sessions/browser/menus.js';
import { SessionView } from '@vswork/workbench/contrib/sessions/browser/parts/sessionView.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import {
    IsPhoneLayoutContext,
    SessionUsesCombinedConfigPickerContext
} from '@vswork/workbench/contrib/sessions/common/contextkeys.js';
import { COMPARE_SESSION_MODELS_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { IChatEntitlementService } from '@vswork/workbench/services/chat/common/chatEntitlementService.js';
import { ISessionsPartService } from '@vswork/workbench/services/sessions/browser/sessionsPartService.js';
import { MockChatSessionsService } from '@vswork/workbench/tests/contrib/chat/common/mockChatSessionsService.js';
import { ITestSessionsService } from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';
import '../../../../src/contrib/chat/browser/modelPicker.js';

const aModel = { identifier: 'copilot-gpt-4o', metadata: {} } as ILanguageModelChatMetadataAndIdentifier;

suite('ModelPicker selectability', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('returns true when models are available', () => {
        assert.strictEqual(
            hasSelectableModel(
                [aModel],
                normalizeModelPickerOptions({
                    showUnavailableFeatured: false,
                    showManageModelsAction: false,
                    showAutoModel: false
                })
            ),
            true
        );
    });

    test('returns false when empty and Auto is unavailable', () => {
        assert.strictEqual(
            hasSelectableModel(
                [],
                normalizeModelPickerOptions({
                    showUnavailableFeatured: false,
                    showManageModelsAction: false,
                    showAutoModel: false
                })
            ),
            false
        );
    });

    test('returns true when empty and Auto support is omitted', () => {
        assert.strictEqual(
            hasSelectableModel(
                [],
                normalizeModelPickerOptions({ showUnavailableFeatured: false, showManageModelsAction: false })
            ),
            true
        );
    });

    test('allows an unresolved selection only when Auto is available', () => {
        const pendingSelection = { reference: 'pending-model' };
        const options = { showUnavailableFeatured: false, showManageModelsAction: false };
        const autoOptions = normalizeModelPickerOptions({ ...options, showAutoModel: true });
        const explicitModelOptions = normalizeModelPickerOptions({ ...options, showAutoModel: false });

        assert.deepStrictEqual(
            {
                auto: hasSendableModelSelection(
                    createModelSelectionState([], autoOptions, undefined, pendingSelection)
                ),
                explicitModel: hasSendableModelSelection(
                    createModelSelectionState([], explicitModelOptions, undefined, pendingSelection)
                )
            },
            { auto: true, explicitModel: false }
        );
    });
});

suite('ModelPicker automation toolbar', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('comparison shortcut requires the Agents window, AI, comparison availability and composer or picker focus', () => {
        const rule = KeybindingsRegistry.getDefaultKeybindings().find(
            (rule) => rule.command === COMPARE_SESSION_MODELS_COMMAND_ID
        );
        assert.ok(rule);
        const context = disposables.add(new ContextKeyService(new TestConfigurationService()));
        const sessionsWindow = IsSessionsWindowContext.bindTo(context);
        const aiEnabled = ChatContextKeys.enabled.bindTo(context);
        const available = ModelComparisonAvailableContext.bindTo(context);
        const input = ChatContextKeys.inputHasFocus.bindTo(context);
        const composer = ChatContextKeys.inChatComposer.bindTo(context);
        const picker = ModelComparisonPickerFocusedContext.bindTo(context);
        const matches = (
            window: boolean,
            ai: boolean,
            canCompare: boolean,
            inputFocused: boolean,
            composerFocused: boolean,
            pickerFocused: boolean
        ) => {
            sessionsWindow.set(window);
            aiEnabled.set(ai);
            available.set(canCompare);
            input.set(inputFocused);
            composer.set(composerFocused);
            picker.set(pickerFocused);
            return context.contextMatchesRules(rule.when ?? undefined);
        };
        assert.deepStrictEqual(
            {
                keybinding: rule.keybinding?.equals(decodeKeybinding(KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyM, OS)),
                input: matches(true, true, true, true, false, false),
                composer: matches(true, true, true, false, true, false),
                picker: matches(true, true, true, false, false, true),
                elsewhere: matches(true, true, true, false, false, false),
                unavailable: matches(true, true, false, true, false, false),
                aiDisabled: matches(true, false, true, true, false, false),
                editorWindow: matches(false, true, true, true, false, false)
            },
            {
                keybinding: true,
                input: true,
                composer: true,
                picker: true,
                elsewhere: false,
                unavailable: false,
                aiDisabled: false,
                editorWindow: false
            }
        );
    });

    test('comparison command targets the focused session view rather than the last registered composer', () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        const calls: string[] = [];
        const focusedView = upcastPartial<SessionView>({ openModelComparison: () => calls.push('focused') });
        const activeView = upcastPartial<SessionView>({ openModelComparison: () => calls.push('active') });
        instantiationService.stub(
            ISessionsPartService,
            upcastPartial<ISessionsPartService>({
                getFocusedSessionView: () => focusedView,
                getSessionView: () => activeView
            })
        );
        instantiationService.stub(
            ISessionsService,
            upcastPartial<ITestSessionsService>({ activeSession: constObservable(undefined) })
        );
        const command = CommandsRegistry.getCommand(COMPARE_SESSION_MODELS_COMMAND_ID);
        assert.ok(command);
        instantiationService.invokeFunction(command.handler);
        assert.deepStrictEqual(calls, ['focused']);
    });

    test('contributes the model picker inside the automation prompt with AI and phone gating', () => {
        const item = MenuRegistry.getMenuItems(Menus.AutomationsDialogInputToolbar).find(
            (item) => isIMenuItem(item) && item.command.id === 'sessions.modelPicker'
        );
        assert.ok(item && isIMenuItem(item));
        const context = disposables.add(new ContextKeyService(new TestConfigurationService()));
        const enabledKey = ChatContextKeys.enabled.bindTo(context);
        const inDialogKey = ChatContextKeys.inAutomationsDialog.bindTo(context);
        const phoneKey = IsPhoneLayoutContext.bindTo(context);
        const combinedKey = SessionUsesCombinedConfigPickerContext.bindTo(context);
        const visible = (enabled: boolean, inDialog: boolean, phone: boolean, combined: boolean) => {
            enabledKey.set(enabled);
            inDialogKey.set(inDialog);
            phoneKey.set(phone);
            combinedKey.set(combined);
            return context.contextMatchesRules(item.when);
        };
        assert.deepStrictEqual(
            {
                desktop: visible(true, true, false, true),
                phone: visible(true, true, true, false),
                combinedPhone: visible(true, true, true, true),
                aiDisabled: visible(false, true, false, false),
                outsideDialog: visible(true, false, false, false)
            },
            { desktop: true, phone: true, combinedPhone: false, aiDisabled: false, outsideDialog: false }
        );
    });

    test('preserves responsive state and opens the registered model picker from its anchor', () => {
        const compact = observableValue('compact', false);
        const anchor = document.createElement('div');
        let openedAt: HTMLElement | undefined;
        const picker = new (class extends mock<ModelPicker>() {
            override show(element?: HTMLElement): void {
                openedAt = element;
            }
            override dispose(): void {}
        })();
        const item = disposables.add(new ModelPickerActionViewItem(picker, compact));
        item.setCompact(true);
        item.show(anchor);
        assert.deepStrictEqual(
            { compact: compact.get(), itemCompact: item.isCompact(), openedAt },
            { compact: true, itemCompact: true, openedAt: anchor }
        );
    });
});

suite('ModelPicker controls', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();

    test('exposes the rendered picker and its existing operations without a session', () => {
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.stub(IChatPhoneInputPresenter, { enabled: constObservable(false) });
        instantiationService.stub(IChatSessionsService, new MockChatSessionsService());
        const modelPickers = new NewChatModelPickerService();
        const selectedModels: string[] = [];
        let opens = 0;
        let disposed = 0;
        instantiationService.stub(ISessionModelSelection, {
            state: constObservable(EMPTY_MODEL_SELECTION_STATE),
            selectModel: (id) => {
                selectedModels.push(id);
                return true;
            }
        });
        instantiationService.stub(ITelemetryService, {});
        instantiationService.stub(IChatPetService, {});
        instantiationService.stub(INewChatModelPickerService, modelPickers);
        instantiationService.stub(IWorkspaceTrustManagementService, {
            onDidChangeTrust: Event.None,
            workspaceTrustInitialized: Promise.resolve()
        });
        instantiationService.stub(IChatEntitlementService, {
            onDidChangeEntitlement: Event.None,
            onDidChangeSentiment: Event.None,
            onDidChangeAnonymous: Event.None
        });
        instantiationService.stubInstance(ModelPickerActionItem, {
            render: () => {},
            openModelPicker: () => opens++,
            setEnabled: () => {},
            isRestrictedMode: () => false,
            isSetupRequired: () => false,
            dispose: () => disposed++
        });
        const picker = disposables.add(instantiationService.createInstance(ModelPicker, constObservable(false)));
        const control = modelPickers.activePicker;
        assert.ok(control);
        const beforeRender = control.getDomNode();
        const first = document.createElement('div');
        const second = document.createElement('div');
        picker.render(first);
        const firstMatches = control.getDomNode() === first;
        picker.render(second);
        control.open();
        const switched = control.switchToModel('vendor/model');
        const secondMatches = control.getDomNode() === second;
        picker.dispose();

        assert.deepStrictEqual(
            {
                beforeRender,
                firstMatches,
                secondMatches,
                opens,
                switched,
                selectedModels,
                disposed,
                activePicker: modelPickers.activePicker
            },
            {
                beforeRender: undefined,
                firstMatches: true,
                secondMatches: true,
                opens: 1,
                switched: true,
                selectedModels: ['vendor/model'],
                disposed: 1,
                activePicker: undefined
            }
        );
    });
});
