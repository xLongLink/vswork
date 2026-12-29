/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise } from '@vswork/core/common/async.js';
import { encodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { CancellationError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { isWeb } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import {
    ConfigurationTarget,
    IConfigurationOverrides,
    IConfigurationService,
    IConfigurationUpdateOverrides
} from '@vswork/platform/configuration/common/configuration.js';
import { IConfirmation, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { ILogService, NullLogService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IURLService } from '@vswork/platform/url/common/url.js';
import { IWorkspaceTrustManagementService } from '@vswork/platform/workspace/common/workspaceTrust.js';

import { PluginUrlHandler } from '../../../../../src/contrib/chat/browser/pluginUrlHandler.js';
import { AICustomizationManagementCommands } from '../../../../../src/contrib/chat/common/aiCustomizationWorkspaceService.js';
import { SessionType } from '../../../../../src/contrib/chat/common/chatSessionsService.js';
import { ChatConfiguration } from '../../../../../src/contrib/chat/common/constants.js';
import { IPluginInstallService } from '../../../../../src/contrib/chat/common/plugins/pluginInstallService.js';
import { IChatEntitlementService } from '../../../../../src/services/chat/common/chatEntitlementService.js';
import { IWorkbenchEnvironmentService } from '../../../../../src/services/environment/common/environmentService.js';
import { IHostService } from '../../../../../src/services/host/browser/host.js';

suite('PluginUrlHandler', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();
    const desktopTest = isWeb ? test.skip : test;

    function createHandler(
        options: {
            confirmed?: boolean;
            confirmation?: Promise<boolean>;
            existingMarketplaceSource?: string;
            hidden?: boolean;
            disabledInWorkspace?: boolean;
            pluginsEnabled?: boolean;
            marketplaceTrusted?: boolean;
            installResult?: { success: boolean; message?: string };
            remoteAuthority?: string;
            cancelled?: boolean;
        } = {}
    ) {
        const instantiationService = store.add(new TestInstantiationService());
        const calls: unknown[] = [];
        const dialogs: IConfirmation[] = [];
        const errors: string[] = [];
        const commands: { id: string; args: unknown[] }[] = [];
        instantiationService.stub(IPluginInstallService, {
            ensureMarketplaceTrusted: (reference) =>
                asPromise(() => {
                    calls.push(['trustMarketplace', reference.rawValue]);
                    return options.marketplaceTrusted ?? true;
                }),
            installPluginFromSource: (source, installOptions) =>
                asPromise(() => {
                    calls.push(['vscodeInstall', source, installOptions]);
                    if (options.cancelled) {
                        throw new CancellationError();
                    }
                    return options.installResult ?? { success: true };
                })
        });
        instantiationService.stub(IURLService, { registerHandler: () => ({ dispose() {} }) });
        instantiationService.stub(IDialogService, {
            confirm: async (confirmation) => {
                dialogs.push(confirmation);
                return { confirmed: options.confirmation ? await options.confirmation : (options.confirmed ?? true) };
            }
        });
        const configuration = new (class extends TestConfigurationService {
            override async updateValue(
                key: string,
                value: unknown,
                overridesOrTarget?: ConfigurationTarget | IConfigurationOverrides | IConfigurationUpdateOverrides
            ): Promise<void> {
                assert.strictEqual(overridesOrTarget, ConfigurationTarget.USER);
                await this.setUserConfiguration(key, value);
            }
        })({
            [ChatConfiguration.PluginsEnabled]: options.pluginsEnabled ?? true,
            [ChatConfiguration.PluginMarketplaces]: options.existingMarketplaceSource
                ? [options.existingMarketplaceSource]
                : []
        });
        instantiationService.stub(IConfigurationService, configuration);
        instantiationService.stub(IChatEntitlementService, {
            sentiment: { hidden: options.hidden, disabledInWorkspace: options.disabledInWorkspace }
        });
        instantiationService.stub(ICommandService, new (class extends mock<ICommandService>() {})());
        instantiationService.stub(ICommandService, 'executeCommand', (id: string, ...args: unknown[]) =>
            asPromise(() => {
                assert.strictEqual(id, AICustomizationManagementCommands.OpenEditor);
                commands.push({ id, args });
            })
        );
        instantiationService.stub(IWorkspaceTrustManagementService, {
            isWorkspaceTrusted: () => false,
            onDidChangeTrust: Event.None,
            setWorkspaceTrust: () => {
                return Promise.reject(new Error('Plugin links must not trust the workspace'));
            }
        });
        instantiationService.stub(IWorkbenchEnvironmentService, { remoteAuthority: options.remoteAuthority });
        instantiationService.stub(IHostService, { focus: async () => {} });
        instantiationService.stub(ILogService, new NullLogService());
        instantiationService.stub(INotificationService, {
            error: (message) => {
                errors.push(String(message));
            }
        });
        return {
            handler: store.add(instantiationService.createInstance(PluginUrlHandler)),
            calls,
            dialogs,
            errors,
            commands,
            configuration
        };
    }

    function uri(path = '/add-marketplace', query = 'ref=acme/plugins'): URI {
        return URI.from({ scheme: 'vscode', authority: 'chat-plugin', path, query });
    }

    test('ignores unrelated authorities and paths', async () => {
        const { handler } = createHandler();
        assert.deepStrictEqual(
            [
                await handler.handleURL(URI.parse('vscode://other/install?source=acme/plugins')),
                await handler.handleURL(uri('/unknown'))
            ],
            [false, false]
        );
    });

    (isWeb ? test : test.skip)('rejects web plugin links before consent or mutation', async () => {
        const fixture = createHandler();
        await fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin&harness=vscode'));
        assert.deepStrictEqual(
            {
                dialogs: fixture.dialogs.length,
                calls: fixture.calls,
                commands: fixture.commands,
                errors: fixture.errors
            },
            {
                dialogs: 0,
                calls: [],
                commands: [],
                errors: [
                    'Unable to complete the plugin link: Open this plugin link in a local VS Code desktop window. Plugin links do not install into a remote workspace or web environment.'
                ]
            }
        );
    });

    for (const [source, expectedSource] of [
        ['acme/plugins', 'acme/plugins'],
        [encodeBase64(VSBuffer.fromString('acme/plugins')), 'acme/plugins'],
        ['https://github.com/acme/plugins.git', 'https://github.com/acme/plugins.git'],
        ['acme/plugins#feature/beta', 'acme/plugins#feature/beta'],
        [encodeBase64(VSBuffer.fromString('acme/plugins#feature/beta')), 'acme/plugins#feature/beta'],
        ['https://github.com/acme/plugins.git#v1.2.3', 'https://github.com/acme/plugins.git#v1.2.3']
    ]) {
        desktopTest(`adds the exact marketplace: ${source}`, async () => {
            const fixture = createHandler();
            await fixture.handler.handleURL(uri('/add-marketplace', `ref=${encodeURIComponent(source)}`));
            assert.deepStrictEqual(
                {
                    calls: fixture.calls,
                    marketplaces: fixture.configuration.getValue(ChatConfiguration.PluginMarketplaces),
                    errors: fixture.errors,
                    commands: fixture.commands
                },
                {
                    calls: [['trustMarketplace', expectedSource]],
                    marketplaces: [expectedSource],
                    errors: [],
                    commands: [
                        {
                            id: AICustomizationManagementCommands.OpenEditor,
                            args: [{ showDiscover: true, sessionType: SessionType.Local, searchQuery: '' }]
                        }
                    ]
                }
            );
        });
    }

    desktopTest('uses the VS Code source installer with the exact plugin and revision', async () => {
        const fixture = createHandler();
        await fixture.handler.handleURL(
            uri('/install', 'source=acme%2Fplugins%23feature%2Fbeta&plugin=my-plugin&harness=vscode')
        );
        assert.deepStrictEqual(
            { calls: fixture.calls, errors: fixture.errors },
            { calls: [['vscodeInstall', 'acme/plugins#feature/beta', { plugin: 'my-plugin' }]], errors: [] }
        );
        assert.ok(
            typeof fixture.dialogs[0].detail === 'string' &&
                fixture.dialogs[0].detail.includes(`VS Code's shared plugin installation on this machine`)
        );
    });

    desktopTest('does not duplicate a configured VS Code marketplace', async () => {
        const fixture = createHandler({
            existingMarketplaceSource: 'https://github.com/ACME/plugins.git#feature/beta'
        });
        await fixture.handler.handleURL(uri('/add-marketplace', 'ref=acme%2Fplugins%23feature%2Fbeta'));
        assert.deepStrictEqual(fixture.configuration.getValue(ChatConfiguration.PluginMarketplaces), [
            'https://github.com/ACME/plugins.git#feature/beta'
        ]);
    });

    desktopTest('does not mutate anything while consent is pending', async () => {
        const confirmation = new DeferredPromise<boolean>();
        const fixture = createHandler({ confirmation: confirmation.p });
        const handling = fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin'));
        await Promise.resolve();
        assert.deepStrictEqual(fixture.calls, []);
        await confirmation.complete(false);
        await handling;
        assert.deepStrictEqual(
            { calls: fixture.calls, commands: fixture.commands, errors: fixture.errors },
            { calls: [], commands: [], errors: [] }
        );
    });

    desktopTest('rechecks plugin availability after consent', async () => {
        const confirmation = new DeferredPromise<boolean>();
        const fixture = createHandler({ confirmation: confirmation.p });
        const handling = fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin'));
        await fixture.configuration.setUserConfiguration(ChatConfiguration.PluginsEnabled, false);
        await confirmation.complete(true);
        await handling;
        assert.deepStrictEqual(
            { calls: fixture.calls, commands: fixture.commands, errors: fixture.errors.length },
            { calls: [], commands: [], errors: 1 }
        );
    });

    desktopTest(`declining consent does not access the installer`, async () => {
        const fixture = createHandler({ confirmed: false });
        await fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin'));
        assert.deepStrictEqual(
            { calls: fixture.calls, commands: fixture.commands, errors: fixture.errors },
            { calls: [], commands: [], errors: [] }
        );
    });

    for (const query of [
        '',
        'ref=invalid',
        'ref=file:///local/repo',
        'ref=acme/plugins&ref=evil/plugins',
        'ref=acme/plugins&harness=',
        'ref=acme/plugins&harness=copilot',
        'ref=acme/plugins&harness=claude',
        'ref=acme/plugins&harness=copilot&harness=vscode'
    ]) {
        test(`rejects invalid marketplace or harness input: ${query}`, async () => {
            const fixture = createHandler();
            await fixture.handler.handleURL(uri('/add-marketplace', query));
            assert.deepStrictEqual(
                { calls: fixture.calls, dialogs: fixture.dialogs.length, errors: fixture.errors.length },
                { calls: [], dialogs: 0, errors: 1 }
            );
        });
    }

    for (const query of [
        'source=acme/plugins',
        'source=acme/plugins&plugin=',
        'source=acme/plugins&plugin=one&plugin=two',
        'source=acme/plugins&plugin=evil%40other',
        'source=acme/plugins&plugin=evil%0Aname'
    ]) {
        test(`requires an unambiguous plugin name: ${query}`, async () => {
            const fixture = createHandler();
            await fixture.handler.handleURL(uri('/install', query));
            assert.deepStrictEqual(
                { calls: fixture.calls, dialogs: fixture.dialogs.length, errors: fixture.errors.length },
                { calls: [], dialogs: 0, errors: 1 }
            );
        });
    }

    for (const options of [
        { hidden: true },
        { disabledInWorkspace: true },
        { pluginsEnabled: false },
        { remoteAuthority: 'ssh-remote+host' }
    ]) {
        test(`rejects disabled or nonlocal flows before consent: ${JSON.stringify(options)}`, async () => {
            const fixture = createHandler(options);
            await fixture.handler.handleURL(uri());
            assert.deepStrictEqual({ calls: fixture.calls, errors: fixture.errors.length }, { calls: [], errors: 1 });
        });
    }

    desktopTest('reports the VS Code installer error', async () => {
        const fixture = createHandler({ installResult: { success: false, message: 'Installation failed' } });
        await fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin'));
        assert.deepStrictEqual(
            { errors: fixture.errors, commands: fixture.commands },
            { errors: ['Unable to complete the plugin link: Installation failed'], commands: [] }
        );
    });

    desktopTest('respects marketplace trust refusal for VS Code', async () => {
        const fixture = createHandler({ marketplaceTrusted: false });
        await fixture.handler.handleURL(uri());
        assert.deepStrictEqual(
            {
                marketplaces: fixture.configuration.getValue(ChatConfiguration.PluginMarketplaces),
                errors: fixture.errors,
                commands: fixture.commands
            },
            { marketplaces: [], errors: [], commands: [] }
        );
    });

    desktopTest('does not report user cancellation as an error', async () => {
        const fixture = createHandler({ cancelled: true });
        await fixture.handler.handleURL(uri('/install', 'source=acme/plugins&plugin=my-plugin'));
        assert.deepStrictEqual({ errors: fixture.errors, commands: fixture.commands }, { errors: [], commands: [] });
    });
});
