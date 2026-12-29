/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/virtualScheduling/index.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { INotification, INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { TestNotificationService } from '@vswork/platform/tests/notification/common/testNotificationService.js';

import { AgentPluginCommandsContribution } from '../../../../../src/contrib/chat/browser/agentPluginCommands.js';
import {
    IPluginUpdatesService,
    IPluginUpdatesState
} from '../../../../../src/contrib/chat/browser/aiCustomization/pluginUpdatesService.js';
import {
    ForceUpdateAgentPluginsCommandId,
    UpdateAgentPluginsCommandId
} from '../../../../../src/contrib/chat/browser/chat.js';
import { SessionType } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import {
    ICustomizationHarnessService,
    ICustomizationPluginUpdateProvider,
    ICustomizationPluginUpdateResult,
    IHarnessDescriptor
} from '../../../../../src/contrib/chat/common/customizationHarnessService.js';
import {
    IPluginInstallService,
    IUpdateAllPluginsOptions
} from '../../../../../src/contrib/chat/common/plugins/pluginInstallService.js';
import { TestProgressService } from '../../../../browser/workbenchTestServices.js';

suite('Agent Plugin Commands', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function setupCommands(checkAndApply?: IPluginUpdatesService['checkAndApply'], copilotChatSelected = true) {
        const instantiationService = store.add(new TestInstantiationService());
        const provider: ICustomizationPluginUpdateProvider = {
            onDidChangeUpdates: Event.None,
            checkForUpdates: () => Promise.resolve([]),
            refreshAndCheckForUpdates: () => Promise.resolve([]),
            update: () => {
                return Promise.reject(new Error('The command must not update every plugin'));
            }
        };
        instantiationService.stub(
            IPluginUpdatesService,
            new (class extends mock<IPluginUpdatesService>() {
                override readonly state = constObservable<IPluginUpdatesState>({
                    provider: copilotChatSelected ? provider : undefined,
                    sessionResource: URI.parse('agent-host-copilotcli:/chat'),
                    checks: [],
                    loading: false
                });
                override checkAndApply =
                    checkAndApply ??
                    (() => {
                        return Promise.reject(new Error('Unexpected update'));
                    });
            })()
        );
        const legacyUpdates: IUpdateAllPluginsOptions[] = [];
        const notifications: Pick<INotification, 'severity' | 'message'>[] = [];
        instantiationService.stub(
            IPluginInstallService,
            new (class extends mock<IPluginInstallService>() {
                override updateAllPlugins(options: IUpdateAllPluginsOptions) {
                    return asPromise(() => {
                        legacyUpdates.push(options);
                        return { updatedNames: [], failedNames: [] };
                    });
                }
            })()
        );
        instantiationService.stub(
            INotificationService,
            new (class extends TestNotificationService {
                override notify(notification: INotification) {
                    notifications.push({ severity: notification.severity, message: notification.message });
                    return super.notify(notification);
                }
            })()
        );
        instantiationService.stub(IProgressService, new TestProgressService());
        instantiationService.stub(
            ICustomizationHarnessService,
            new (class extends mock<ICustomizationHarnessService>() {
                override findHarnessById(id: string): IHarnessDescriptor | undefined {
                    return id === SessionType.AgentHostCopilot && checkAndApply
                        ? { id, label: 'Copilot', icon: Codicon.copilot, pluginUpdateProvider: provider }
                        : undefined;
                }
            })()
        );
        store.add(new AgentPluginCommandsContribution(new MockContextKeyService()));
        const run = async (id = UpdateAgentPluginsCommandId): Promise<void> => {
            const command = CommandsRegistry.getCommand(id);
            assert.ok(command);
            await instantiationService.invokeFunction(command.handler);
        };
        return { run, legacyUpdates, notifications };
    }

    test('both commands check and apply only confirmed Copilot updates and preserve VS Code force behavior', async () => {
        let copilotRuns = 0;
        const { run, legacyUpdates, notifications } = setupCommands((plugin) =>
            asPromise(() => {
                assert.strictEqual(plugin, undefined);
                copilotRuns++;
                return [{ name: 'docs', marketplace: 'tools', success: true, changed: true }];
            })
        );

        await run();
        await run(ForceUpdateAgentPluginsCommandId);

        assert.deepStrictEqual(
            { legacyUpdates, copilotRuns, notifications },
            {
                legacyUpdates: [{ force: false }, { force: true }],
                copilotRuns: 2,
                notifications: Array.from({ length: 2 }, () => ({
                    severity: Severity.Info,
                    message: 'Updated Copilot plugins: docs@tools'
                }))
            }
        );
    });

    test('reports current Copilot plugins as up to date', async () => {
        const { run, notifications } = setupCommands(() =>
            Promise.resolve([{ name: 'docs', marketplace: 'tools', success: true, changed: false }])
        );

        await run();

        assert.deepStrictEqual(notifications, [{ severity: Severity.Info, message: 'Plugins are up to date.' }]);
    });

    test('asks for a Copilot CLI chat instead of updating every plugin when none is selected', async () => {
        const { run, legacyUpdates, notifications } = setupCommands(() => {
            return Promise.reject(new Error('Unexpected update'));
        }, false);

        await run();

        assert.deepStrictEqual(
            { legacyUpdates, notifications },
            {
                legacyUpdates: [{ force: false }],
                notifications: [
                    {
                        severity: Severity.Info,
                        message: 'Select a Copilot CLI chat to check for Copilot plugin updates.'
                    }
                ]
            }
        );
    });

    test('reports SDK failures and manifest warnings without treating them as up to date', async () => {
        const { run, notifications } = setupCommands(() =>
            Promise.resolve([
                { name: 'broken', marketplace: 'tools', success: false, error: 'Not permitted' },
                {
                    name: 'docs',
                    marketplace: 'tools',
                    success: true,
                    changed: false,
                    warnings: ['Ignored a manifest field']
                }
            ])
        );

        await run();

        assert.deepStrictEqual(notifications, [
            { severity: Severity.Error, message: 'Failed to update Copilot plugins: broken@tools: Not permitted' },
            {
                severity: Severity.Warning,
                message: 'Copilot plugin update warnings: docs@tools: Ignored a manifest field'
            }
        ]);
    });

    test('does not claim plugins are up to date when an older runtime omits whether they changed', async () => {
        const { run, notifications } = setupCommands(() =>
            Promise.resolve([{ name: 'docs', marketplace: 'tools', success: true }])
        );

        await run();

        assert.deepStrictEqual(notifications, [
            { severity: Severity.Info, message: 'Copilot plugin update complete.' }
        ]);
    });

    test('stops waiting for a slow SDK update without restarting it and reports its eventual failure', () =>
        runWithFakedTimers({ useFakeTimers: true }, async () => {
            const pending = new DeferredPromise<readonly ICustomizationPluginUpdateResult[]>();
            const busyMessage = 'another plugin mutation is still in progress; please try again once it finishes';
            let attempts = 0;
            const { run, legacyUpdates, notifications } = setupCommands(() =>
                ++attempts === 1 ? pending.p : Promise.resolve([])
            );
            const start = Date.now();
            await run();
            const waited = Date.now() - start;
            await run(ForceUpdateAgentPluginsCommandId);
            await pending.error(new Error(busyMessage));
            await run();

            const inBackground =
                'Copilot is still updating plugins in the background. VS Code will report the result when it finishes.';
            assert.deepStrictEqual(
                { waited, attempts, legacyUpdates, notifications },
                {
                    waited: 30_000,
                    attempts: 2,
                    legacyUpdates: [{ force: false }, { force: false }],
                    notifications: [
                        { severity: Severity.Info, message: inBackground },
                        { severity: Severity.Info, message: inBackground },
                        { severity: Severity.Error, message: `Failed to update Copilot plugins: ${busyMessage}` },
                        { severity: Severity.Info, message: 'Plugins are up to date.' }
                    ]
                }
            );
        }));

    test('retains the VS Code-only update when the SDK provider is unavailable', async () => {
        const { run, legacyUpdates, notifications } = setupCommands();

        await run(ForceUpdateAgentPluginsCommandId);

        assert.deepStrictEqual(
            { legacyUpdates, notifications },
            {
                legacyUpdates: [{ force: true }],
                notifications: [{ severity: Severity.Info, message: 'Plugins are up to date.' }]
            }
        );
    });
});
