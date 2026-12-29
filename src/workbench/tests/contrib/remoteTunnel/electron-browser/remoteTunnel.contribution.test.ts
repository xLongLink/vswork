/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { ITunnelApplicationConfig } from '@vswork/core/common/product.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfirmation, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { INativeEnvironmentService } from '@vswork/platform/environment/common/environment.js';
import { NullLoggerService } from '@vswork/platform/log/common/log.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import {
    IQuickInputHideEvent,
    IQuickInputService,
    IQuickPick,
    IQuickPickItem,
    QuickInputHideReason
} from '@vswork/platform/quickinput/common/quickInput.js';
import {
    type ActiveTunnelMode,
    INACTIVE_TUNNEL_MODE,
    IRemoteTunnelService,
    type IRemoteTunnelSession,
    type TunnelStatus
} from '@vswork/platform/remoteTunnel/common/remoteTunnel.js';
import { InMemoryStorageService, IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';
import { testIWorkspace } from '@vswork/platform/tests/workspace/common/testWorkspace.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import {
    RemoteTunnelCommandIds,
    RemoteTunnelWorkbenchContribution
} from '../../../../src/contrib/remoteTunnel/electron-browser/remoteTunnel.contribution.js';
import {
    AuthenticationSession,
    AuthenticationSessionAccount,
    IAuthenticationProvider,
    IAuthenticationService
} from '../../../../src/services/authentication/common/authentication.js';
import { IExtensionService } from '../../../../src/services/extensions/common/extensions.js';
import { NotificationService } from '../../../../src/services/notification/common/notificationService.js';
import { TestProgressService } from '../../../browser/workbenchTestServices.js';

const tunnelApplicationConfig: ITunnelApplicationConfig = {
    authenticationProviders: { github: { scopes: ['user:email'] } },
    editorWebUrl: '',
    extension: { extensionId: 'ms-vscode.remote-server', friendlyName: 'Remote Tunnels' }
};

const githubSession: AuthenticationSession = {
    id: 'github-session',
    accessToken: 'github-token',
    account: { id: 'github-account', label: 'GitHub Account' },
    scopes: ['user:email']
};

class TestAuthenticationService extends mock<IAuthenticationService>() {
    override readonly declaredProviders = [{ id: 'github', label: 'GitHub' }];
    readonly requestedSessions: Array<{ providerId: string; scopes: readonly string[] | undefined }> = [];
    readonly createdSessions: Array<{ providerId: string; scopes: readonly string[]; account?: string }> = [];

    private readonly provider = new (class extends mock<IAuthenticationProvider>() {
        override readonly id = 'github';
        override readonly label = 'GitHub';
        override readonly supportsMultipleAccounts = false;
    })();

    constructor(
        private readonly sessions: readonly AuthenticationSession[],
        private readonly createdSession = githubSession,
        private readonly accounts = sessions.map((session) => session.account)
    ) {
        super();
    }

    override getProvider(): IAuthenticationProvider {
        return this.provider;
    }

    override getAccounts(): Promise<readonly AuthenticationSessionAccount[]> {
        return asPromise(() => {
            return this.accounts;
        });
    }

    override getSessions(
        ...[providerId, scopes]: Parameters<IAuthenticationService['getSessions']>
    ): Promise<readonly AuthenticationSession[]> {
        this.requestedSessions.push({ providerId, scopes: Array.isArray(scopes) ? scopes : undefined });
        return Promise.resolve(this.sessions);
    }

    override createSession(
        ...[providerId, scopes, options]: Parameters<IAuthenticationService['createSession']>
    ): Promise<AuthenticationSession> {
        this.createdSessions.push({
            providerId,
            scopes: Array.isArray(scopes) ? scopes : [],
            ...(options?.account ? { account: options.account.id } : {})
        });
        return Promise.resolve(this.createdSession);
    }
}

class TestQuickInputService extends mock<IQuickInputService>() {
    createQuickPickCalls = 0;

    override createQuickPick<T extends IQuickPickItem>(options: {
        useSeparators: true;
    }): IQuickPick<T, { useSeparators: true }>;
    override createQuickPick<T extends IQuickPickItem>(options?: {
        useSeparators: boolean;
    }): IQuickPick<T, { useSeparators: false }>;
    override createQuickPick(): never {
        this.createQuickPickCalls++;
        throw new Error('Unexpected quick pick');
    }
}

/** Dismisses every quick pick as soon as it is shown. */
class DismissingQuickInputService extends mock<IQuickInputService>() {
    override createQuickPick<T extends IQuickPickItem>(options: {
        useSeparators: true;
    }): IQuickPick<T, { useSeparators: true }>;
    override createQuickPick<T extends IQuickPickItem>(options?: {
        useSeparators: boolean;
    }): IQuickPick<T, { useSeparators: false }>;
    override createQuickPick<T extends IQuickPickItem>():
        IQuickPick<T, { useSeparators: true }> | IQuickPick<T, { useSeparators: false }> {
        const onDidHide = new Emitter<IQuickInputHideEvent>();
        return upcastPartial<IQuickPick<T, { useSeparators: true }>>({
            onDidHide: onDidHide.event,
            onDidAccept: Event.None,
            show: () => onDidHide.fire({ reason: QuickInputHideReason.Gesture }),
            dispose: () => onDidHide.dispose()
        });
    }
}

class TestRemoteTunnelService extends mock<IRemoteTunnelService>() {
    override readonly onDidChangeTunnelStatus: IRemoteTunnelService['onDidChangeTunnelStatus'] = Event.None;
    override readonly onDidChangeMode = Event.None;
    override readonly onDidTokenFailed = Event.None;
    readonly startedModes: ActiveTunnelMode[] = [];

    override getMode() {
        return Promise.resolve(INACTIVE_TUNNEL_MODE);
    }

    override getTunnelStatus(): Promise<TunnelStatus> {
        return Promise.resolve({ type: 'disconnected' });
    }

    override initialize(): Promise<TunnelStatus> {
        return Promise.resolve({ type: 'disconnected' });
    }

    override startTunnel(mode: ActiveTunnelMode): Promise<TunnelStatus> {
        return asPromise(() => {
            this.startedModes.push(mode);
            return {
                type: 'connected',
                info: { tunnelName: 'test-tunnel', isAttached: false },
                serviceInstallFailed: false
            };
        });
    }

    readonly startedSecondarySessions: IRemoteTunnelSession[] = [];
    /** The status a tunnel next to the GitHub environment starts with. */
    secondaryStatus: TunnelStatus = {
        type: 'connected',
        info: { tunnelName: 'test-tunnel', isAttached: false },
        serviceInstallFailed: false
    };
    readonly stoppedSecondary: Array<
        { readonly unlessConnected?: boolean; readonly onlyIfDisconnected?: boolean } | undefined
    > = [];

    override startSecondaryTunnel(session: IRemoteTunnelSession): Promise<TunnelStatus> {
        return asPromise(() => {
            this.startedSecondarySessions.push(session);
            return this.secondaryStatus;
        });
    }

    override stopSecondaryTunnel(options?: {
        readonly unlessConnected?: boolean;
        readonly onlyIfDisconnected?: boolean;
    }): Promise<void> {
        return asPromise(() => {
            this.stoppedSecondary.push(options);
        });
    }

    override getTunnelName(): Promise<string | undefined> {
        return Promise.resolve(undefined);
    }
}

class TestEnvironmentService extends mock<INativeEnvironmentService>() {
    override readonly logsHome = URI.parse('test:///logs');
    override readonly userHome = URI.file('/test/home');
}

class TestExtensionService extends mock<IExtensionService>() {
    override whenInstalledExtensionsRegistered(): Promise<boolean> {
        return Promise.resolve(true);
    }

    override getExtension() {
        return Promise.resolve(undefined);
    }
}

class TestDialogService extends mock<IDialogService>() {
    override confirm() {
        return Promise.resolve({ confirmed: true });
    }
}

/** Records the details of the confirmations it shows and answers them with {@link confirmed}. */
class RecordingDialogService extends mock<IDialogService>() {
    readonly details: IConfirmation['detail'][] = [];

    constructor(private readonly confirmed: boolean) {
        super();
    }

    override confirm(confirmation: IConfirmation) {
        return asPromise(() => {
            this.details.push(confirmation.detail);
            return { confirmed: this.confirmed };
        });
    }
}
class TestCommandService extends mock<ICommandService>() {}
class TestWorkspaceContextService extends mock<IWorkspaceContextService>() {
    override getWorkspace() {
        return testIWorkspace({ id: 'test', folders: [] });
    }
}
class TestNotificationService extends mock<INotificationService>() {}

/** How this computer is shared as a GitHub environment. */
function createContribution(
    store: Pick<DisposableStore, 'add'>,
    authenticationService: TestAuthenticationService,
    quickInputService: IQuickInputService,
    remoteTunnelService: TestRemoteTunnelService,
    dialogService: IDialogService = new TestDialogService(),
    notificationService: INotificationService = new TestNotificationService()
): RemoteTunnelWorkbenchContribution {
    return store.add(
        new RemoteTunnelWorkbenchContribution(
            authenticationService,
            dialogService,
            new TestExtensionService(),
            store.add(new MockContextKeyService()),
            new (class extends mock<IProductService>() {
                override readonly tunnelApplicationName = 'Code';
                override readonly tunnelApplicationConfig = tunnelApplicationConfig;
            })(),
            store.add(new InMemoryStorageService()),
            store.add(new NullLoggerService()),
            quickInputService,
            new TestEnvironmentService(),
            remoteTunnelService,
            new TestCommandService(),
            new TestWorkspaceContextService(),
            new TestProgressService(),
            notificationService
        )
    );
}

suite('RemoteTunnelWorkbenchContribution', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('declining the tunnel preview cancels without starting a tunnel', async () => {
        const authenticationService = new TestAuthenticationService([githubSession]);
        const quickInputService = new TestQuickInputService();
        const remoteTunnelService = new TestRemoteTunnelService();
        createContribution(store, authenticationService, quickInputService, remoteTunnelService);
        const instantiation = store.add(new TestInstantiationService());
        const storageService = store.add(new InMemoryStorageService());
        instantiation.set(IStorageService, storageService);
        instantiation.set(IRemoteTunnelService, remoteTunnelService);
        instantiation.set(INotificationService, new TestNotificationService());
        instantiation.set(IClipboardService, new (class extends mock<IClipboardService>() {})());
        instantiation.set(IProductService, new (class extends mock<IProductService>() {})());
        instantiation.set(IQuickInputService, quickInputService);
        let confirmations = 0;
        instantiation.set(
            IDialogService,
            new (class extends mock<IDialogService>() {
                override confirm() {
                    return asPromise(() => {
                        confirmations++;
                        return { confirmed: false };
                    });
                }
            })()
        );
        const result = await instantiation.invokeFunction(
            CommandsRegistry.getCommand(RemoteTunnelCommandIds.turnOn)!.handler
        );
        assert.deepStrictEqual(
            {
                result,
                confirmations,
                startedModes: remoteTunnelService.startedModes,
                quickPicks: quickInputService.createQuickPickCalls,
                authentication: authenticationService.requestedSessions
            },
            { result: 'canceled', confirmations: 1, startedModes: [], quickPicks: 0, authentication: [] }
        );
    });

    function turnOn(quickInputService: IQuickInputService, authenticationProviderId?: 'github') {
        const instantiation = store.add(new TestInstantiationService());
        instantiation.set(IStorageService, store.add(new InMemoryStorageService()));
        // Reporting a failure would call these services' missing notify and executeCommand methods and throw.
        instantiation.set(INotificationService, new TestNotificationService());
        instantiation.set(ICommandService, new TestCommandService());
        instantiation.set(IClipboardService, new (class extends mock<IClipboardService>() {})());
        instantiation.set(IDialogService, new TestDialogService());
        instantiation.set(IQuickInputService, quickInputService);
        instantiation.set(IProductService, new (class extends mock<IProductService>() {})());
        return instantiation.invokeFunction(CommandsRegistry.getCommand(RemoteTunnelCommandIds.turnOn)!.handler, {
            showServiceOption: false,
            showSuccessNotification: false,
            authenticationProviderId
        });
    }

    test('dismissing the account picker cancels without starting a tunnel or reporting a failure', async () => {
        const remoteTunnelService = new TestRemoteTunnelService();
        const quickInputService = new DismissingQuickInputService();
        createContribution(
            store,
            new TestAuthenticationService([githubSession]),
            quickInputService,
            remoteTunnelService
        );
        const result = await turnOn(quickInputService);
        assert.deepStrictEqual(
            { result, startedModes: remoteTunnelService.startedModes },
            { result: 'canceled', startedModes: [] }
        );
    });

    for (const hasLink of [false, true]) {
        test(`preserves success notification links without interpreting tunnel names (web link: ${hasLink})`, async () => {
            const tunnelName = 'test-[Open](command:unexpected)';
            const authenticationService = new TestAuthenticationService([githubSession]);
            const quickInputService = new TestQuickInputService();
            const remoteTunnelService = new (class extends TestRemoteTunnelService {
                override startTunnel(): Promise<TunnelStatus> {
                    return asPromise(() => {
                        return {
                            type: 'connected',
                            info: {
                                tunnelName,
                                isAttached: false,
                                ...(hasLink ? { link: 'https://example.com/tunnel', domain: 'example.com' } : {})
                            },
                            serviceInstallFailed: false
                        };
                    });
                }
            })();
            createContribution(store, authenticationService, quickInputService, remoteTunnelService);
            const storageService = store.add(new InMemoryStorageService());
            const notificationService = store.add(new NotificationService(storageService));
            store.add(
                toDisposable(() => {
                    for (const notification of [...notificationService.model.notifications]) {
                        notification.close();
                    }
                })
            );
            const instantiation = store.add(new TestInstantiationService());
            const copied: string[] = [];
            instantiation.set(INotificationService, notificationService);
            instantiation.set(IStorageService, storageService);
            instantiation.set(
                IClipboardService,
                new (class extends mock<IClipboardService>() {
                    override writeText(text: string): Promise<void> {
                        return asPromise(() => {
                            copied.push(text);
                        });
                    }
                })()
            );
            instantiation.set(ICommandService, new TestCommandService());
            instantiation.set(IDialogService, new TestDialogService());
            instantiation.set(IQuickInputService, quickInputService);
            instantiation.set(IProductService, new (class extends mock<IProductService>() {})());
            await instantiation.invokeFunction(CommandsRegistry.getCommand(RemoteTunnelCommandIds.turnOn)!.handler, {
                showServiceOption: false,
                authenticationProviderId: 'github'
            });

            const notification = notificationService.model.notifications[0];
            if (hasLink) {
                await notification.actions!.primary![0].run();
            }
            assert.deepStrictEqual(
                {
                    includesLiteralName: notification.message.linkedText.toString().includes(tunnelName),
                    links: notification.message.linkedText.nodes.filter((node) => typeof node !== 'string'),
                    copied
                },
                {
                    includesLiteralName: true,
                    links: hasLink
                        ? [
                              { label: tunnelName, href: `command:${RemoteTunnelCommandIds.configure}` },
                              { label: 'example.com', href: 'https://example.com/tunnel/test/home' },
                              { label: 'Remote Tunnels', href: 'https://code.visualstudio.com/docs/remote/tunnels' },
                              { label: 'configure', href: `command:${RemoteTunnelCommandIds.manage}` },
                              { label: 'turn off', href: `command:${RemoteTunnelCommandIds.turnOff}` }
                          ]
                        : [
                              { label: 'configure', href: `command:${RemoteTunnelCommandIds.configure}` },
                              { label: 'turn off', href: `command:${RemoteTunnelCommandIds.turnOff}` }
                          ],
                    copied: hasLink ? ['https://example.com/tunnel/test/home'] : []
                }
            );
        });
    }

    test('turn off waits for the tunnel to stop', async () => {
        const stopped = new DeferredPromise<void>();
        const remoteTunnelService = new (class extends TestRemoteTunnelService {
            override stopTunnel(): Promise<void> {
                return stopped.p;
            }
        })();
        createContribution(
            store,
            new TestAuthenticationService([githubSession]),
            new TestQuickInputService(),
            remoteTunnelService
        );
        const instantiation = store.add(new TestInstantiationService());
        let resolved = false;
        const turnOff = Promise.resolve(
            instantiation.invokeFunction(CommandsRegistry.getCommand(RemoteTunnelCommandIds.turnOff)!.handler)
        ).then(() => {
            resolved = true;
        });

        await timeout(0);
        const beforeStop = resolved;
        void stopped.complete();
        await turnOff;

        assert.deepStrictEqual({ beforeStop, afterStop: resolved }, { beforeStop: false, afterStop: true });
    });

    test('starts Agents remote access with an existing GitHub session without an authentication quick pick', async () => {
        const authenticationService = new TestAuthenticationService([githubSession]);
        const quickInputService = new TestQuickInputService();
        const remoteTunnelService = new TestRemoteTunnelService();
        createContribution(store, authenticationService, quickInputService, remoteTunnelService);

        await turnOn(quickInputService, 'github');

        assert.deepStrictEqual(
            {
                quickPickCalls: quickInputService.createQuickPickCalls,
                requestedSessions: authenticationService.requestedSessions,
                createdSessions: authenticationService.createdSessions,
                startedModes: remoteTunnelService.startedModes
            },
            {
                quickPickCalls: 0,
                requestedSessions: [{ providerId: 'github', scopes: ['user:email'] }],
                createdSessions: [],
                startedModes: [
                    {
                        active: true,
                        asService: false,
                        session: {
                            providerId: 'github',
                            sessionId: 'github-session',
                            token: 'github-token',
                            accountLabel: 'GitHub Account'
                        }
                    }
                ]
            }
        );
    });

    for (const { reason, sessions, accounts, rejected, detail } of [
        {
            reason: 'not signed in',
            sessions: [],
            accounts: [],
            rejected: false,
            detail: 'Dev tunnels use your GitHub account so that only you can connect to this computer. Your browser will open for you to sign in.'
        },
        {
            reason: 'missing permissions',
            sessions: [],
            accounts: [githubSession.account],
            rejected: false,
            detail: `Dev tunnels use your GitHub account so that only you can connect to this computer. You're signed in, but dev tunnels also need permission to read your email address and organizations. Your browser will open for you to allow this.`
        },
        {
            reason: 'rejected session',
            sessions: [githubSession],
            accounts: [githubSession.account],
            rejected: true,
            detail: 'Dev tunnels use your GitHub account so that only you can connect to this computer. Your current sign-in no longer works for dev tunnels, so your browser will open for you to sign in again.'
        }
    ]) {
        test(`explains why Agents remote access needs a GitHub sign-in before signing in (${reason})`, async () => {
            const authenticationService = new TestAuthenticationService(sessions, githubSession, accounts);
            const quickInputService = new TestQuickInputService();
            const status = store.add(new Emitter<TunnelStatus>());
            const remoteTunnelService = new (class extends TestRemoteTunnelService {
                override readonly onDidChangeTunnelStatus = status.event;
            })();
            const dialogService = new RecordingDialogService(true);
            createContribution(store, authenticationService, quickInputService, remoteTunnelService, dialogService);
            if (rejected) {
                status.fire({
                    type: 'disconnected',
                    onTokenFailed: {
                        providerId: 'github',
                        sessionId: githubSession.id,
                        accountLabel: githubSession.account.label
                    }
                });
            }

            await turnOn(quickInputService, 'github');

            assert.deepStrictEqual(
                {
                    details: dialogService.details,
                    quickPickCalls: quickInputService.createQuickPickCalls,
                    createdSessions: authenticationService.createdSessions,
                    startedModes: remoteTunnelService.startedModes
                },
                {
                    details: [detail],
                    quickPickCalls: 0,
                    createdSessions: [{ providerId: 'github', scopes: ['user:email'] }],
                    startedModes: [
                        {
                            active: true,
                            asService: false,
                            session: {
                                providerId: 'github',
                                sessionId: 'github-session',
                                token: 'github-token',
                                accountLabel: 'GitHub Account'
                            }
                        }
                    ]
                }
            );
        });
    }

    test('declining the GitHub sign-in cancels Agents remote access without signing in or starting a tunnel', async () => {
        const authenticationService = new TestAuthenticationService([]);
        const remoteTunnelService = new TestRemoteTunnelService();
        const dialogService = new RecordingDialogService(false);
        const quickInputService = new TestQuickInputService();
        createContribution(store, authenticationService, quickInputService, remoteTunnelService, dialogService);

        const result = await turnOn(quickInputService, 'github');

        assert.deepStrictEqual(
            {
                result,
                confirmations: dialogService.details.length,
                createdSessions: authenticationService.createdSessions,
                startedModes: remoteTunnelService.startedModes
            },
            { result: 'canceled', confirmations: 1, createdSessions: [], startedModes: [] }
        );
    });
});
