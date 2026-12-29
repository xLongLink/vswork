/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { VSBuffer } from '@vswork/core/common/buffer.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationScope,
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ConfigurationService } from '@vswork/platform/configuration/common/configurationService.js';
import { FileService } from '@vswork/platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '@vswork/platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { NullPolicyService } from '@vswork/platform/policy/common/policy.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';

import { createChatHarness } from './chatTestHarness.js';
import '@vswork/workbench/contrib/chat/browser/agentSessionsConfiguration.js';
import {
    areNewSessionWelcomePhrasesEnabled,
    isSessionEnvironmentPickerEnabled,
    isSessionWorkspaceOptOutEnabled
} from '@vswork/workbench/contrib/sessions/browser/chat/newChatWidget.js';
import { SharedChatInputComposer } from '@vswork/workbench/contrib/sessions/browser/chat/sharedChatInputComposer.js';
import {
    AGENTS_PICKER_IN_ATTACH_CONTEXT_MENU_SETTING,
    ENVIRONMENT_PICKER_SETTING,
    NEW_SESSION_COMPOSER_OPTIONS_EXPANDED_SETTING,
    NEW_SESSION_WELCOME_PHRASES_SETTING,
    WORKSPACE_OPT_OUT_SETTING
} from '@vswork/workbench/contrib/sessions/common/chatConstants.js';
import '../../../../src/contrib/chat/browser/chat.contribution.js';

// Capture the registered schema before configuration tests reset the shared registry.
const retiredComposerSettings = [
    'sessions.chat.experimental.newSessionComposerLayout',
    'sessions.chat.unifiedWorkspacePicker.enabled',
    'chat.agentSessions.consolidatedRemoteWorkspaces'
].map(
    (key) =>
        Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).getConfigurationProperties()[key]
);
const environmentPickerProperty = Registry.as<IConfigurationRegistry>(
    ConfigurationExtensions.Configuration
).getConfigurationProperties()[ENVIRONMENT_PICKER_SETTING];
const workspaceOptOutProperty = Registry.as<IConfigurationRegistry>(
    ConfigurationExtensions.Configuration
).getConfigurationProperties()[WORKSPACE_OPT_OUT_SETTING];
const newSessionComposerOptionsExpandedProperty = Registry.as<IConfigurationRegistry>(
    ConfigurationExtensions.Configuration
).getConfigurationProperties()[NEW_SESSION_COMPOSER_OPTIONS_EXPANDED_SETTING];
const agentsPickerInAttachContextMenuProperty = Registry.as<IConfigurationRegistry>(
    ConfigurationExtensions.Configuration
).getConfigurationProperties()[AGENTS_PICKER_IN_ATTACH_CONTEXT_MENU_SETTING];
const newSessionWelcomePhrasesProperty = Registry.as<IConfigurationRegistry>(
    ConfigurationExtensions.Configuration
).getConfigurationProperties()[NEW_SESSION_WELCOME_PHRASES_SETTING];

suite('New session composer layout', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('Environment picker is a default-on window setting without an experimental tag', () => {
        assert.deepStrictEqual(
            {
                type: environmentPickerProperty.type,
                default: environmentPickerProperty.default,
                scope: environmentPickerProperty.scope,
                tags: environmentPickerProperty.tags,
                experiment: environmentPickerProperty.experiment
            },
            {
                type: 'boolean',
                default: true,
                scope: ConfigurationScope.WINDOW,
                tags: ['onExP'],
                experiment: { mode: 'auto' }
            }
        );
    });

    test('workspace opt-out is a default-off experiment-controlled window setting', () => {
        assert.deepStrictEqual(
            {
                type: workspaceOptOutProperty.type,
                default: workspaceOptOutProperty.default,
                scope: workspaceOptOutProperty.scope,
                tags: workspaceOptOutProperty.tags,
                experiment: workspaceOptOutProperty.experiment
            },
            {
                type: 'boolean',
                default: false,
                scope: ConfigurationScope.WINDOW,
                tags: ['experimental', 'onExP'],
                experiment: { mode: 'auto' }
            }
        );
    });

    test('workspace opt-out requires its own setting', () => {
        const results: boolean[] = [];
        for (const enabled of [undefined, false, true]) {
            const configuration = new TestConfigurationService({ [WORKSPACE_OPT_OUT_SETTING]: enabled });
            store.add(configuration.onDidChangeConfigurationEmitter);
            results.push(isSessionWorkspaceOptOutEnabled(configuration));
        }
        assert.deepStrictEqual(results, [false, false, true]);
    });

    for (const environmentPicker of [undefined, false, true]) {
        test(`Environment picker ${environmentPicker}`, () => {
            const configurationService = new TestConfigurationService({
                [ENVIRONMENT_PICKER_SETTING]: environmentPicker
            });
            store.add(configurationService.onDidChangeConfigurationEmitter);
            assert.strictEqual(
                isSessionEnvironmentPickerEnabled(configurationService),
                !isWeb && environmentPicker === true
            );
        });
    }

    test('retired composer settings are no longer registered', () => {
        assert.deepStrictEqual(retiredComposerSettings, [undefined, undefined, undefined]);
    });

    test('can be configured in Agents settings', () => {
        assert.deepStrictEqual(
            {
                optionsDefault: newSessionComposerOptionsExpandedProperty.default,
                optionsScope: newSessionComposerOptionsExpandedProperty.scope,
                optionsExperimentMode: newSessionComposerOptionsExpandedProperty.experiment?.mode,
                agentsPickerScope: agentsPickerInAttachContextMenuProperty.scope,
                agentsPickerExperiment: agentsPickerInAttachContextMenuProperty.experiment
            },
            {
                optionsDefault: true,
                optionsScope: ConfigurationScope.APPLICATION,
                optionsExperimentMode: 'auto',
                agentsPickerScope: ConfigurationScope.WINDOW,
                agentsPickerExperiment: { mode: 'auto' }
            }
        );
    });

    test('welcome phrases respect their own setting', () => {
        const configurations = [
            new TestConfigurationService({ [NEW_SESSION_WELCOME_PHRASES_SETTING]: false }),
            new TestConfigurationService({ [NEW_SESSION_WELCOME_PHRASES_SETTING]: true })
        ];
        for (const configurationService of configurations) {
            store.add(configurationService.onDidChangeConfigurationEmitter);
        }

        assert.deepStrictEqual(
            configurations.map((configurationService) => ({
                welcomePhrases: areNewSessionWelcomePhrasesEnabled(configurationService)
            })),
            [{ welcomePhrases: false }, { welcomePhrases: true }]
        );
    });

    test('welcome phrases default on while retaining automatic experiments', () => {
        assert.deepStrictEqual(
            {
                type: newSessionWelcomePhrasesProperty.type,
                default: newSessionWelcomePhrasesProperty.default,
                scope: newSessionWelcomePhrasesProperty.scope,
                tags: newSessionWelcomePhrasesProperty.tags,
                experiment: newSessionWelcomePhrasesProperty.experiment
            },
            {
                type: 'boolean',
                default: true,
                scope: ConfigurationScope.APPLICATION,
                tags: ['experimental', 'onExP'],
                experiment: { mode: 'auto' }
            }
        );
    });

    test('welcome phrases respect explicit off and the persisted Hide choice', async () => {
        const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);
        if (!configurationRegistry.getConfigurationProperties()[NEW_SESSION_WELCOME_PHRASES_SETTING]) {
            const configurationNode = {
                properties: { [NEW_SESSION_WELCOME_PHRASES_SETTING]: newSessionWelcomePhrasesProperty }
            };
            configurationRegistry.registerConfiguration(configurationNode);
            store.add(toDisposable(() => configurationRegistry.deregisterConfigurations([configurationNode])));
        }
        const logService = new NullLogService();
        const fileService = store.add(new FileService(logService));
        store.add(fileService.registerProvider(Schemas.inMemory, store.add(new InMemoryFileSystemProvider())));
        const settings = URI.from({ scheme: Schemas.inMemory, path: '/settings.json' });
        await fileService.writeFile(settings, VSBuffer.fromString('{}'));
        const configurationService = store.add(
            new ConfigurationService(settings, fileService, new NullPolicyService(), logService)
        );
        await configurationService.initialize();
        const defaultEnabled = areNewSessionWelcomePhrasesEnabled(configurationService);

        await configurationService.updateValue(NEW_SESSION_WELCOME_PHRASES_SETTING, false, ConfigurationTarget.USER);
        const explicitOff = areNewSessionWelcomePhrasesEnabled(configurationService);
        await configurationService.updateValue(
            NEW_SESSION_WELCOME_PHRASES_SETTING,
            undefined,
            ConfigurationTarget.USER
        );
        const resetEnabled = areNewSessionWelcomePhrasesEnabled(configurationService);

        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(IConfigurationService, configurationService);
        const hideCommand = CommandsRegistry.getCommand('workbench.action.sessions.hideWelcomeMessage');
        assert.ok(hideCommand);
        await instantiationService.invokeFunction(hideCommand.handler);
        await configurationService.reloadConfiguration();

        assert.deepStrictEqual(
            {
                defaultEnabled,
                explicitOff,
                resetEnabled,
                hidden: areNewSessionWelcomePhrasesEnabled(configurationService),
                userValue: configurationService.inspect<boolean>(NEW_SESSION_WELCOME_PHRASES_SETTING).userValue
            },
            { defaultEnabled: true, explicitOff: false, resetEnabled: true, hidden: false, userValue: false }
        );
    });

    test('places repository controls in the workspace row and restores their home', () => {
        const repositoryControlsHome = document.createElement('div');
        const repositoryControls = document.createElement('div');
        repositoryControls.textContent = 'Repository';
        repositoryControlsHome.append(repositoryControls);
        const pickerRow = document.createElement('div');
        const workspacePicker = document.createElement('div');
        workspacePicker.textContent = 'Workspace';
        const harnessPicker = document.createElement('div');
        harnessPicker.classList.add('sessions-chat-session-type-picker');
        harnessPicker.textContent = 'Harness';
        pickerRow.append(workspacePicker, harnessPicker);
        let visibilityUpdates = 0;
        const harness = createChatHarness(SharedChatInputComposer, {
            _repositoryControlsContainer: repositoryControls,
            _repositoryControlsHome: repositoryControlsHome,
            _updateBottomContainerVisibility: () => visibilityUpdates++
        });
        harness.placeRepositoryControls(pickerRow);
        const experimentalOrder = Array.from(pickerRow.children, (element) => element.textContent);
        harness.placeRepositoryControls();

        assert.deepStrictEqual(
            {
                experimentalOrder,
                restoredOrder: Array.from(pickerRow.children, (element) => element.textContent),
                home: Array.from(repositoryControlsHome.children, (element) => element.textContent),
                visibilityUpdates
            },
            {
                experimentalOrder: ['Workspace', 'Repository', 'Harness'],
                restoredOrder: ['Workspace', 'Harness'],
                home: ['Repository'],
                visibilityUpdates: 2
            }
        );
    });

    test('tabs through repository controls when they are placed in the workspace row', () => {
        const repositoryControlsHome = document.createElement('div');
        const repositoryControls = document.createElement('div');
        repositoryControlsHome.append(repositoryControls);
        const controls = ['Worktree', 'Branch'].map((label) => {
            const slot = document.createElement('div');
            slot.className = 'sessions-chat-picker-slot';
            const control = document.createElement('button');
            control.textContent = label;
            control.tabIndex = label === 'Worktree' ? 0 : -1;
            slot.append(control);
            repositoryControls.append(slot);
            return control;
        });
        const pickerRow = document.createElement('div');
        const root = document.createElement('div');
        root.append(repositoryControlsHome, pickerRow);
        document.body.append(root);
        store.add(toDisposable(() => root.remove()));
        const harness = createChatHarness(SharedChatInputComposer, {
            _repositoryControlsContainer: repositoryControls,
            _repositoryControlsHome: repositoryControlsHome,
            _updateBottomContainerVisibility: () => {}
        });
        harness.placeRepositoryControls(pickerRow);
        repositoryControls.addEventListener('keydown', (event) =>
            harness['_navigateRepositionedRepositoryControls'](event)
        );

        controls[0].focus();
        const forward = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        controls[0].dispatchEvent(forward);
        const afterForward = document.activeElement;
        const leaving = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        controls[1].dispatchEvent(leaving);
        const backward = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
        controls[1].dispatchEvent(backward);

        assert.deepStrictEqual(
            {
                forwardPrevented: forward.defaultPrevented,
                branchFocused: afterForward === controls[1],
                leavingPrevented: leaving.defaultPrevented,
                backwardPrevented: backward.defaultPrevented,
                worktreeFocused: document.activeElement === controls[0]
            },
            {
                forwardPrevented: true,
                branchFocused: true,
                leavingPrevented: false,
                backwardPrevented: true,
                worktreeFocused: true
            }
        );
    });
});
