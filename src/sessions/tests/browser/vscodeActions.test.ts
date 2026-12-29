/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asPromise } from '@vswork/core/common/async.js';
import '../../src/browser/parts/media/titlebarpart.css';
import '@vswork/workbench/browser/media/style.css';
import assert from 'assert';

import { IGitHubEnvironmentDevTunnelService } from '@vswork/agents/common/missionControlEnvironment.js';
import { IRemoteAgentHostEntry, RemoteAgentHostEntryType } from '@vswork/agents/common/remoteAgentHostService.js';
import { NullGitHubEnvironmentDevTunnelService } from '@vswork/agents/tests/common/testGitHubEnvironmentDevTunnelService.js';
import { $, append } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Action } from '@vswork/core/common/actions.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Event } from '@vswork/core/common/event.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { agentHostAuthority, toAgentHostUri } from '@vswork/platform/agentHost/common/agentHostUri.js';
import { AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING } from '@vswork/platform/chat/common/chatSettings.js';
import { IConfigurationChangeEvent } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { NullTelemetryService } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { TestExperimentTriggerTelemetryService } from '@vswork/platform/tests/telemetry/common/experimentTriggerTestUtils.js';
import { getIconRegistry } from '@vswork/platform/theme/common/iconRegistry.js';
import { IsAuxiliaryWindowContext, LayoutModeContext } from '@vswork/workbench/common/contextkeys.js';
import { ISessionsProvidersService } from '@vswork/workbench/contrib/sessions/browser/sessionsProvidersService.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { IAgentHostSessionsProvider } from '@vswork/workbench/contrib/sessions/common/agentHostSessionsProvider.js';
import { ISessionsProvider } from '@vswork/workbench/contrib/sessions/common/sessionsProvider.js';
import { IChat, ISessionWorkspace } from '@vswork/workbench/services/sessions/common/session.js';
import {
    ITestSessionsService,
    ITestSessionWithChat,
    stubSessionHostsFromSessionsService
} from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';
import { NullWorkbenchAssignmentService } from '@vswork/workbench/tests/services/assignment/common/nullAssignmentService.js';

import { OpenInVSCodeAction } from '../../src/browser/actions/vscodeActions.js';
import { AgentsWindowMenus } from '../../src/browser/agentsWindowMenus.js';
import { OpenInVSCodeTitleBarWidget } from '../../src/browser/widget/openInVSCodeWidget.js';

suite('Web Open in Editor', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    for (const [connection, expected] of [
        [
            {
                type: RemoteAgentHostEntryType.CloudSandbox,
                address: 'cloudsandbox:environment',
                environmentId: 'environment'
            },
            { authority: '', path: '', query: 'windowId=_blank' }
        ]
    ] satisfies [IRemoteAgentHostEntry['connection'], { authority: string; path: string; query: string }][]) {
        test(`routes ${connection.type} without opening remote paths locally`, async () => {
            const instantiationService = store.add(new TestInstantiationService());
            const calls: { authority: string; path: string; query: string; openExternal: boolean | undefined }[] = [];
            const folder = toAgentHostUri(
                URI.from({ scheme: 'file', path: '/c:/Users/test/project' }),
                agentHostAuthority(connection.address)
            );
            const workspace = upcastPartial<ISessionWorkspace>({
                folders: [{ workingDirectory: folder, root: folder, name: 'project', description: undefined }]
            });
            const session = upcastPartial<ITestSessionWithChat>({
                resource: URI.from({ scheme: 'test', path: '/session' }),
                providerId: 'test',
                activeChat: constObservable(upcastPartial<IChat>({ workspace: constObservable(workspace) }))
            });
            const provider: ISessionsProvider = upcastPartial<IAgentHostSessionsProvider>({
                id: 'agenthost-test',
                remoteAddress: connection.address
            });
            instantiationService.stub(
                ISessionsService,
                upcastPartial<ITestSessionsService>({ activeSession: constObservable(session) })
            );
            stubSessionHostsFromSessionsService(instantiationService);
            instantiationService.stub(
                ISessionsProvidersService,
                upcastPartial<ISessionsProvidersService>({
                    getProvider: <T extends ISessionsProvider>() => provider as T
                })
            );
            instantiationService.stub(IGitHubEnvironmentDevTunnelService, new NullGitHubEnvironmentDevTunnelService());
            instantiationService.stub(ITelemetryService, NullTelemetryService);
            instantiationService.stub(IProductService, upcastPartial<IProductService>({ urlProtocol: 'vscode-test' }));
            instantiationService.stub(
                IOpenerService,
                new (class extends mock<IOpenerService>() {
                    override open(resource: URI | string, options?: { openExternal?: boolean }): Promise<boolean> {
                        return asPromise(() => {
                            const uri = typeof resource === 'string' ? URI.parse(resource) : resource;
                            calls.push({
                                authority: uri.authority,
                                path: uri.path,
                                query: uri.query,
                                openExternal: options?.openExternal
                            });
                            return true;
                        });
                    }
                })()
            );

            await instantiationService.invokeFunction((accessor) => new OpenInVSCodeAction().run(accessor));

            assert.deepStrictEqual(calls, [{ ...expected, openExternal: true }]);

            calls.length = 0;
            const clickedChat = upcastPartial<IChat>({
                resource: URI.parse('test:/nested-chat'),
                workspace: constObservable(workspace)
            });
            await instantiationService.invokeFunction((accessor) =>
                new OpenInVSCodeAction().run(accessor, { session, chat: clickedChat })
            );

            assert.deepStrictEqual(calls, [{ ...expected, openExternal: true }]);
        });
    }
});

suite('Open in Editor in Agents windows', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    function attach(container: HTMLElement): HTMLElement {
        const root = append(mainWindow.document.body, $('.monaco-workbench'));
        root.style.cssText = 'position: fixed; top: 0; left: 0';
        store.add(toDisposable(() => root.remove()));
        append(root, container);
        return root;
    }

    async function waitForObservation(element: HTMLElement): Promise<boolean> {
        await Promise.resolve();
        return new Promise((resolve) => {
            const observer = new mainWindow.IntersectionObserver((entries) => {
                observer.disconnect();
                resolve(entries[0].isIntersecting);
            });
            observer.observe(element);
        });
    }

    test('uses the editor icon for the product quality', () => {
        const keybindings = upcastPartial<IKeybindingService>({ appendKeybinding: (label) => `${label} (shortcut)` });
        const configuration = new TestConfigurationService({ [AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING]: true });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const results = ['stable', 'insider', 'exploration', undefined].map((quality) => {
            const action = store.add(new Action('test', 'Open in Editor'));
            const widget = store.add(
                new OpenInVSCodeTitleBarWidget(
                    action,
                    undefined,
                    'test',
                    upcastPartial<IProductService>({ quality }),
                    NullHoverService,
                    keybindings,
                    configuration,
                    NullTelemetryService,
                    new NullWorkbenchAssignmentService(),
                    new NullLogService()
                )
            );
            const container = document.createElement('div');
            widget.render(container);
            const icon = container.querySelector('.open-in-vscode-titlebar-widget-icon');
            return {
                icon: icon?.className,
                hidden: icon?.getAttribute('aria-hidden'),
                label: container.getAttribute('aria-label')
            };
        });
        assert.deepStrictEqual(
            {
                results,
                stableDefault: getIconRegistry().getIcon('open-in-vscode')?.defaults,
                insidersDefault: getIconRegistry().getIcon('open-in-vscode-insiders')?.defaults
            },
            {
                results: [
                    {
                        icon: 'open-in-vscode-titlebar-widget-icon codicon codicon-open-in-vscode',
                        hidden: 'true',
                        label: 'Open in VS Code Editor Window (shortcut)'
                    },
                    {
                        icon: 'open-in-vscode-titlebar-widget-icon codicon codicon-open-in-vscode-insiders',
                        hidden: 'true',
                        label: 'Open in VS Code Editor Window (shortcut)'
                    },
                    {
                        icon: 'open-in-vscode-titlebar-widget-icon codicon codicon-open-in-vscode',
                        hidden: 'true',
                        label: 'Open in VS Code Editor Window (shortcut)'
                    },
                    {
                        icon: 'open-in-vscode-titlebar-widget-icon codicon codicon-open-in-vscode',
                        hidden: 'true',
                        label: 'Open in VS Code Editor Window (shortcut)'
                    }
                ],
                stableDefault: Codicon.vscode,
                insidersDefault: Codicon.vscodeInsiders
            }
        );
    });

    for (const useCodicons of [false, true]) {
        test(`uses the ${useCodicons ? 'codicon' : 'branded'} editor icon in the ${useCodicons ? 'treatment' : 'control'} arm and logs its trigger`, async () => {
            const setting = AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING;
            const configuration = new (class extends TestConfigurationService {
                override inspect<T>(key: string) {
                    const inspected = super.inspect<T>(key);
                    return key === setting
                        ? { ...inspected, userValue: undefined, userLocalValue: undefined }
                        : inspected;
                }
            })({ [setting]: useCodicons });
            store.add(configuration.onDidChangeConfigurationEmitter);
            const telemetry = new TestExperimentTriggerTelemetryService();
            const keybindings = upcastPartial<IKeybindingService>({
                appendKeybinding: (label) => `${label} (shortcut)`
            });
            const action = store.add(new Action('test', 'Open in Editor'));
            const widget = store.add(
                new OpenInVSCodeTitleBarWidget(
                    action,
                    undefined,
                    'test',
                    upcastPartial<IProductService>({ quality: 'stable' }),
                    NullHoverService,
                    keybindings,
                    configuration,
                    telemetry,
                    new NullWorkbenchAssignmentService(),
                    new NullLogService()
                )
            );
            const container = document.createElement('div');
            widget.render(container);
            const icon = container.querySelector<HTMLElement>('.open-in-vscode-titlebar-widget-icon')!;
            icon.style.cssText = 'width: 16px; height: 16px';
            const triggered = Event.toPromise(telemetry.onDidTrigger);
            const root = attach(container);
            root.style.display = 'none';
            assert.strictEqual(await waitForObservation(container), false);
            assert.strictEqual(telemetry.triggers.length, 0);
            root.style.display = '';
            // Revealing an unpainted element does not schedule an intersection update in headless WebKit.
            await Promise.all([triggered, waitForObservation(container)]);
            assert.deepStrictEqual(
                {
                    hasCodicon: icon?.classList.contains('codicon'),
                    triggerLogged: telemetry.triggers.includes(`config.${setting}`)
                },
                { hasCodicon: useCodicons, triggerLogged: true }
            );

            await configuration.setUserConfiguration(setting, !useCodicons);
            configuration.onDidChangeConfigurationEmitter.fire(
                new (class extends mock<IConfigurationChangeEvent>() {
                    override affectsConfiguration(section: string): boolean {
                        return section === setting;
                    }
                })()
            );
            assert.strictEqual(icon?.classList.contains('codicon'), !useCodicons);
        });

        test(`logs the editor icon trigger when a user resets to the ${useCodicons ? 'codicon' : 'branded'} default`, async () => {
            const setting = AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING;
            const configuration = new (class extends TestConfigurationService {
                usingDefault = false;
                override inspect<T>(key: string) {
                    const inspected = super.inspect<T>(key);
                    return key === setting && this.usingDefault
                        ? { ...inspected, userValue: undefined, userLocalValue: undefined }
                        : inspected;
                }
            })({ [setting]: !useCodicons });
            store.add(configuration.onDidChangeConfigurationEmitter);
            const telemetry = new TestExperimentTriggerTelemetryService();
            const keybindings = upcastPartial<IKeybindingService>({ appendKeybinding: (label) => label });
            const action = store.add(new Action('test', 'Open in Editor'));
            const widget = store.add(
                new OpenInVSCodeTitleBarWidget(
                    action,
                    undefined,
                    'test',
                    upcastPartial<IProductService>({ quality: 'stable' }),
                    NullHoverService,
                    keybindings,
                    configuration,
                    telemetry,
                    new NullWorkbenchAssignmentService(),
                    new NullLogService()
                )
            );
            const change = new (class extends mock<IConfigurationChangeEvent>() {
                override affectsConfiguration(section: string): boolean {
                    return section === setting;
                }
            })();
            configuration.usingDefault = true;
            configuration.onDidChangeConfigurationEmitter.fire(change);
            configuration.usingDefault = false;
            const container = document.createElement('div');
            widget.render(container);
            container.querySelector<HTMLElement>('.open-in-vscode-titlebar-widget-icon')!.style.cssText =
                'width: 16px; height: 16px';
            attach(container);
            assert.strictEqual(await waitForObservation(container), true);
            const beforeReset = [...telemetry.triggers];

            await configuration.setUserConfiguration(setting, useCodicons);
            configuration.usingDefault = true;
            const triggered = Event.toPromise(telemetry.onDidTrigger);
            configuration.onDidChangeConfigurationEmitter.fire(change);
            configuration.onDidChangeConfigurationEmitter.fire(change);
            await triggered;
            assert.deepStrictEqual(
                {
                    beforeReset,
                    hasCodicon: container
                        .querySelector('.open-in-vscode-titlebar-widget-icon')
                        ?.classList.contains('codicon'),
                    triggers: telemetry.triggers
                },
                { beforeReset: [], hasCodicon: useCodicons, triggers: [`config.${setting}`] }
            );
        });
    }

    test('editor icon uses the title bar foreground in active and inactive windows', () => {
        const root = append(mainWindow.document.body, $('.monaco-workbench.agent-sessions-workbench'));
        root.style.cssText =
            '--vscode-titleBar-activeForeground: #ffffff; --vscode-titleBar-inactiveForeground: #aabbcc; --vscode-icon-foreground: #000000';
        store.add(toDisposable(() => root.remove()));
        const titlebar = append(root, $('.part.titlebar'));
        const titlebarContainer = append(titlebar, $('.sessions-titlebar-container'));
        const center = append(titlebarContainer, $('.titlebar-center'));
        const actions = append(center, $('.titlebar-actions-container'));
        const actionBar = append(actions, $('.monaco-action-bar'));
        const container = append(actionBar, $('li.action-item'));
        const configuration = new TestConfigurationService({ [AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING]: true });
        store.add(configuration.onDidChangeConfigurationEmitter);
        const action = store.add(new Action('test', 'Open in Editor'));
        const keybindings = upcastPartial<IKeybindingService>({ appendKeybinding: (label) => label });
        const widget = store.add(
            new OpenInVSCodeTitleBarWidget(
                action,
                undefined,
                'test',
                upcastPartial<IProductService>({ quality: 'stable' }),
                NullHoverService,
                keybindings,
                configuration,
                NullTelemetryService,
                new NullWorkbenchAssignmentService(),
                new NullLogService()
            )
        );
        widget.render(container);
        const icon = container.querySelector<HTMLElement>('.open-in-vscode-titlebar-widget-icon')!;
        const colors = ['vs', 'vs-dark', 'hc-black', 'hc-light'].map((theme) => {
            root.classList.add(theme);
            const active = mainWindow.getComputedStyle(icon).color;
            container.classList.add('disabled');
            const disabled = mainWindow.getComputedStyle(icon).color;
            container.classList.remove('disabled');
            titlebar.classList.add('inactive');
            const inactive = mainWindow.getComputedStyle(icon).color;
            titlebar.classList.remove('inactive');
            root.classList.remove(theme);
            return { active, disabled, inactive };
        });
        const expected = {
            active: 'rgb(255, 255, 255)',
            disabled: 'rgb(255, 255, 255)',
            inactive: 'rgb(170, 187, 204)'
        };
        assert.deepStrictEqual(colors, [expected, expected, expected, expected]);
    });

    for (const expandOnHover of [true, false]) {
        test(`uses the ${expandOnHover ? 'control' : 'treatment'} behavior for hover expansion and logs the experiment trigger`, async () => {
            const treatmentName = 'sessionsOpenInEditorTitleBarExpandOnHover';
            const assignment = new (class extends NullWorkbenchAssignmentService {
                override getTreatment<T extends string | number | boolean>(name: string): Promise<T | undefined> {
                    return asPromise(() => {
                        return name === treatmentName ? (expandOnHover as T) : undefined;
                    });
                }
            })();
            const telemetry = new TestExperimentTriggerTelemetryService();
            const configuration = new TestConfigurationService({ [AGENTS_WINDOW_TITLE_BAR_ICONS_SETTING]: true });
            store.add(configuration.onDidChangeConfigurationEmitter);
            const keybindings = upcastPartial<IKeybindingService>({
                appendKeybinding: (label) => `${label} (shortcut)`
            });
            const action = store.add(new Action('test', 'Open in Editor'));
            const widget = store.add(
                new OpenInVSCodeTitleBarWidget(
                    action,
                    undefined,
                    'test',
                    upcastPartial<IProductService>({ quality: 'stable' }),
                    NullHoverService,
                    keybindings,
                    configuration,
                    telemetry,
                    assignment,
                    new NullLogService()
                )
            );
            const container = $('div');
            widget.render(container);
            attach(container);
            const triggered = Event.toPromise(telemetry.onDidTrigger);
            container.dispatchEvent(new MouseEvent('mouseenter'));
            await triggered;
            const label = container.querySelector<HTMLElement>('.open-in-vscode-titlebar-widget-label')!;
            container.classList.add('hovered');
            const hoverLabelMaxWidth = mainWindow.getComputedStyle(label).maxWidth;
            container.classList.remove('hovered');

            assert.deepStrictEqual(
                {
                    expandOnHover: container.classList.contains('expand-on-hover'),
                    hoverLabelMaxWidth,
                    ariaLabel: container.getAttribute('aria-label'),
                    triggers: telemetry.triggers
                },
                {
                    expandOnHover,
                    hoverLabelMaxWidth: expandOnHover ? '200px' : '0px',
                    ariaLabel: 'Open in VS Code Editor Window (shortcut)',
                    triggers: [treatmentName]
                }
            );
        });
    }

    test('shows in the main window and in chat windows, as the main window always showed it, and not in editor windows', () => {
        const menus = new OpenInVSCodeAction().desc.menu;
        const when = (Array.isArray(menus) ? menus : [menus]).find(
            (menu) => menu?.id === AgentsWindowMenus.TitleBarCenterRight
        )?.when;
        const contextKeyService = store.add(new ContextKeyService(new TestConfigurationService()));
        const shows = (auxiliary: boolean, layoutMode: string | undefined) => {
            const scoped = store.add(contextKeyService.createScoped(document.createElement('div')));
            IsAuxiliaryWindowContext.bindTo(scoped).set(auxiliary);
            LayoutModeContext.bindTo(scoped).set(layoutMode);
            return scoped.contextMatchesRules(when);
        };

        assert.deepStrictEqual(
            {
                main: shows(false, undefined),
                chatWindow: shows(true, 'sideBySide'),
                editorWindow: shows(true, undefined)
            },
            { main: true, chatWindow: true, editorWindow: false }
        );
    });
});
