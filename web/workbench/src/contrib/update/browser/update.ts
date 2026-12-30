/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Promises, Throttler } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, MutableDisposable } from '@vswork/core/common/lifecycle.js';
import { isWeb } from '@vswork/core/common/platform.js';
import severity from '@vswork/core/common/severity.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { getInternalOrg } from '@vswork/platform/assignment/common/assignment.js';
import { CommandsRegistry } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    ContextKeyExpr,
    IContextKey,
    IContextKeyService,
    RawContextKey
} from '@vswork/platform/contextkey/common/contextkey.js';
import { IsWebContext } from '@vswork/platform/contextkey/common/contextkeys.js';
import { IDefaultAccountService } from '@vswork/platform/defaultAccount/common/defaultAccount.js';
import { IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import {
    INotificationService,
    NotificationPriority,
    Severity
} from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { IUpdateService, State as UpdateState, StateType } from '@vswork/platform/update/common/update.js';
import {
    IUserDataSyncEnablementService,
    IUserDataSyncService,
    IUserDataSyncStoreManagementService,
    SyncStatus,
    UserDataSyncStoreType
} from '@vswork/platform/userDataSync/common/userDataSync.js';

import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IActivityService, IBadge, NumberBadge, ProgressBadge } from '../../../services/activity/common/activity.js';
import { IBrowserWorkbenchEnvironmentService } from '../../../services/environment/browser/environmentService.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { IUserDataSyncWorkbenchService } from '../../../services/userDataSync/common/userDataSync.js';
import { UpdateGlobalActivityBadgeVisibleContext } from '../common/update.js';
import { IVersion, tryParseVersion } from '../common/updateUtils.js';
import { ReleaseNotesManager } from './releaseNotesEditor.js';
import { ReleaseNotesSource } from './releaseNotesTelemetry.js';

export const CONTEXT_UPDATE_STATE = new RawContextKey<string>('updateState', StateType.Uninitialized);
export const MAJOR_MINOR_UPDATE_AVAILABLE = new RawContextKey<boolean>('majorMinorUpdateAvailable', false);

let releaseNotesManager: ReleaseNotesManager | undefined = undefined;

export function showReleaseNotesInEditor(
    instantiationService: IInstantiationService,
    version: string,
    useCurrentFile: boolean,
    source: ReleaseNotesSource = 'other'
) {
    if (!releaseNotesManager) {
        releaseNotesManager = instantiationService.createInstance(ReleaseNotesManager);
    }

    return releaseNotesManager.show(version, useCurrentFile, source);
}

async function openLatestReleaseNotesInBrowser(accessor: ServicesAccessor) {
    const openerService = accessor.get(IOpenerService);
    const productService = accessor.get(IProductService);

    if (productService.releaseNotesUrl) {
        const uri = URI.parse(productService.releaseNotesUrl);
        await openerService.open(uri);
    } else {
        throw new Error(
            nls.localize(
                'update.noReleaseNotesOnline',
                'This version of {0} does not have release notes online',
                productService.nameLong
            )
        );
    }
}

async function showReleaseNotes(accessor: ServicesAccessor, version: string) {
    const instantiationService = accessor.get(IInstantiationService);
    try {
        await showReleaseNotesInEditor(instantiationService, version, false, 'updateMenu');
    } catch (err) {
        try {
            await instantiationService.invokeFunction(openLatestReleaseNotesInBrowser);
        } catch (err2) {
            throw new Error(
                `${err instanceof Error ? err.message : String(err)} and ${err2 instanceof Error ? err2.message : String(err2)}`,
                { cause: err2 }
            );
        }
    }
}

/**
 * Appends update-related menu items to the given menu. This registers menu items
 * for all update states (idle, checking, downloading, etc.) that show the current
 * update status. The underlying commands (`update.check`, `update.restart`, etc.)
 * must be registered separately.
 */
export function appendUpdateMenuItems(menuId: MenuId, group: string): void {
    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.check', title: nls.localize('checkForUpdates', 'Check for Updates...') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Idle)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.checking',
            title: nls.localize('checkingForUpdates2', 'Checking for Updates...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.CheckingForUpdates)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.downloadNow', title: nls.localize('download update_1', 'Download Update (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.AvailableForDownload)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.downloading',
            title: nls.localize('DownloadingUpdate', 'Downloading Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Downloading)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: { id: 'update.install', title: nls.localize('installUpdate...', 'Install Update... (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Downloaded)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.updating',
            title: nls.localize('installingUpdate', 'Installing Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Updating)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        command: {
            id: 'update.cancelling',
            title: nls.localize('cancellingUpdateMenuEntry', 'Cancelling Update...'),
            precondition: ContextKeyExpr.false()
        },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Cancelling)
    });

    MenuRegistry.appendMenuItem(menuId, {
        group,
        order: 2,
        command: { id: 'update.restart', title: nls.localize('restartToUpdate', 'Restart to Update (1)') },
        when: CONTEXT_UPDATE_STATE.isEqualTo(StateType.Ready)
    });
}

function isMajorMinorUpdate(before: IVersion, after: IVersion): boolean {
    return before.major < after.major || before.minor < after.minor;
}

export class ProductContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.update.releaseNotes';

    private static readonly KEY = 'releaseNotes/lastVersion';

    constructor(
        @IStorageService storageService: IStorageService,
        @IInstantiationService instantiationService: IInstantiationService,
        @INotificationService notificationService: INotificationService,
        @IBrowserWorkbenchEnvironmentService
        environmentService: IBrowserWorkbenchEnvironmentService,
        @IOpenerService openerService: IOpenerService,
        @IConfigurationService configurationService: IConfigurationService,
        @IHostService hostService: IHostService,
        @IProductService productService: IProductService
    ) {
        if (isWeb) {
            return;
        }

        hostService
            .hadLastFocus()
            .then((hadLastFocus) => {
                if (!hadLastFocus) {
                    return;
                }

                const lastVersion = tryParseVersion(
                    storageService.get(ProductContribution.KEY, StorageScope.APPLICATION, '')
                );
                const currentVersion = tryParseVersion(productService.version);
                const shouldShowReleaseNotes = configurationService.getValue<boolean>('update.showReleaseNotes');
                const shouldShowPostInstallInfo = configurationService.getValue<boolean>('update.showPostInstallInfo');
                const releaseNotesUrl = productService.releaseNotesUrl;

                // was there a major/minor update? if so, open release notes (unless post-install info is enabled, which takes over)
                if (
                    shouldShowReleaseNotes &&
                    !shouldShowPostInstallInfo &&
                    !environmentService.skipReleaseNotes &&
                    releaseNotesUrl &&
                    lastVersion &&
                    currentVersion &&
                    isMajorMinorUpdate(lastVersion, currentVersion)
                ) {
                    showReleaseNotesInEditor(
                        instantiationService,
                        productService.version,
                        false,
                        'automaticUpdate'
                    ).then(undefined, () => {
                        notificationService.prompt(
                            severity.Info,
                            nls.localize(
                                'read the release notes',
                                'Welcome to {0} v{1}! Would you like to read the Release Notes?',
                                productService.nameLong,
                                productService.version
                            ),
                            [
                                {
                                    label: nls.localize('releaseNotes', 'Release Notes'),
                                    run: () => {
                                        const uri = URI.parse(releaseNotesUrl);
                                        openerService.open(uri)?.catch(onUnexpectedError);
                                    }
                                }
                            ],
                            { priority: NotificationPriority.OPTIONAL }
                        );
                    });
                }

                storageService.store(
                    ProductContribution.KEY,
                    productService.version,
                    StorageScope.APPLICATION,
                    StorageTarget.MACHINE
                );
            })
            .catch(onUnexpectedError);
    }
}

export class UpdateContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.update.status';

    private state: UpdateState;
    private readonly badgeDisposable = this._register(new MutableDisposable());
    private updateStateContextKey: IContextKey<string>;
    private majorMinorUpdateAvailableContextKey: IContextKey<boolean>;

    constructor(
        @IStorageService storageService: IStorageService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IDialogService private readonly dialogService: IDialogService,
        @IUpdateService private readonly updateService: IUpdateService,
        @IActivityService private readonly activityService: IActivityService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IProductService private readonly productService: IProductService,
        @IHostService private readonly hostService: IHostService
    ) {
        super();
        this.state = updateService.state;
        this.updateStateContextKey = CONTEXT_UPDATE_STATE.bindTo(contextKeyService);
        this.majorMinorUpdateAvailableContextKey = MAJOR_MINOR_UPDATE_AVAILABLE.bindTo(contextKeyService);

        this._register(updateService.onStateChange(this.onUpdateStateChange.bind(this)));

        const updateGlobalActivityBadgeContextKeys = new Set(UpdateGlobalActivityBadgeVisibleContext.keys());
        this._register(
            contextKeyService.onDidChangeContext((e) => {
                if (e.affectsSome(updateGlobalActivityBadgeContextKeys)) {
                    this.updateBadge(this.updateService.state);
                }
            })
        );

        this.onUpdateStateChange(this.updateService.state)?.catch(onUnexpectedError);

        /*
		The `update/lastKnownVersion` and `update/updateNotificationTime` storage keys are used in
		combination to figure out when to show a message to the user that he should update.

		This message should appear if the user has received an update notification but hasn't
		updated since 5 days.
		*/

        const currentVersion = this.productService.commit;
        const lastKnownVersion = storageService.get('update/lastKnownVersion', StorageScope.APPLICATION);

        // if current version != stored version, clear both fields
        if (currentVersion !== lastKnownVersion) {
            storageService.remove('update/lastKnownVersion', StorageScope.APPLICATION);
            storageService.remove('update/updateNotificationTime', StorageScope.APPLICATION);
        }

        this.registerGlobalActivityActions();
    }

    private async onUpdateStateChange(state: UpdateState): Promise<void> {
        this.updateStateContextKey.set(state.type);

        switch (state.type) {
            case StateType.Idle:
                // Themed dialog shown from the last focused window; the windowless macOS case is handled by the main process.
                if (state.notAvailable && !state.error && (await this.hostService.hadLastFocus())) {
                    this.dialogService
                        .info(nls.localize('noUpdatesAvailable', 'There are currently no updates available.'))
                        ?.catch(onUnexpectedError);
                }
                break;

            case StateType.Ready: {
                const productVersion = state.update.productVersion;
                if (productVersion) {
                    const currentVersion = tryParseVersion(this.productService.version);
                    const nextVersion = tryParseVersion(productVersion);
                    this.majorMinorUpdateAvailableContextKey.set(
                        Boolean(currentVersion && nextVersion && isMajorMinorUpdate(currentVersion, nextVersion))
                    );
                }
                break;
            }
        }

        this.updateBadge(state);

        this.state = state;
    }

    private updateBadge(state: UpdateState): void {
        let badge: IBadge | undefined;

        if (
            state.type === StateType.AvailableForDownload ||
            state.type === StateType.Downloaded ||
            state.type === StateType.Ready
        ) {
            badge = new NumberBadge(1, () =>
                nls.localize('updateIsReady', 'New {0} update available.', this.productService.nameShort)
            );
        } else if (state.type === StateType.CheckingForUpdates) {
            badge = new ProgressBadge(() =>
                nls.localize('checkingForUpdates', 'Checking for {0} updates...', this.productService.nameShort)
            );
        } else if (state.type === StateType.Downloading || state.type === StateType.Overwriting) {
            badge = new ProgressBadge(() =>
                nls.localize('downloading', 'Downloading {0} update...', this.productService.nameShort)
            );
        } else if (state.type === StateType.Updating) {
            badge = new ProgressBadge(() => nls.localize('updating', 'Updating {0}...', this.productService.nameShort));
        } else if (state.type === StateType.Cancelling) {
            badge = new ProgressBadge(() =>
                nls.localize('cancellingUpdate', 'Cancelling {0} update...', this.productService.nameShort)
            );
        }

        this.badgeDisposable.clear();

        if (badge && this.contextKeyService.contextMatchesRules(UpdateGlobalActivityBadgeVisibleContext)) {
            this.badgeDisposable.value = this.activityService.showGlobalActivity({ badge });
        }
    }

    private registerGlobalActivityActions(): void {
        CommandsRegistry.registerCommand('update.check', () => this.updateService.checkForUpdates(true));
        CommandsRegistry.registerCommand('update.checking', () => {});
        CommandsRegistry.registerCommand('update.downloadNow', () => this.updateService.downloadUpdate(true));
        CommandsRegistry.registerCommand('update.downloading', () => {});
        CommandsRegistry.registerCommand('update.install', () => this.updateService.applyUpdate());
        CommandsRegistry.registerCommand('update.updating', () => {});
        CommandsRegistry.registerCommand('update.cancelling', () => {});
        CommandsRegistry.registerCommand('update.restart', () => this.updateService.quitAndInstall());
        CommandsRegistry.registerCommand('_update.state', () => {
            return this.state;
        });

        appendUpdateMenuItems(MenuId.GlobalActivity, '7_update');

        if (this.productService.quality === 'stable') {
            CommandsRegistry.registerCommand('update.showUpdateReleaseNotes', () => {
                if (this.updateService.state.type !== StateType.Ready) {
                    return;
                }

                const productVersion = this.updateService.state.update.productVersion;
                if (productVersion) {
                    this.instantiationService
                        .invokeFunction((accessor) => showReleaseNotes(accessor, productVersion))
                        ?.catch(onUnexpectedError);
                }
            });
            MenuRegistry.appendMenuItem(MenuId.GlobalActivity, {
                group: '7_update',
                order: 1,
                command: {
                    id: 'update.showUpdateReleaseNotes',
                    title: nls.localize('showUpdateReleaseNotes', 'Show Update Release Notes')
                },
                when: ContextKeyExpr.and(CONTEXT_UPDATE_STATE.isEqualTo(StateType.Ready), MAJOR_MINOR_UPDATE_AVAILABLE)
            });
        }
    }
}

export class SwitchProductQualityContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.switchProductQuality';

    constructor(
        @IProductService private readonly productService: IProductService,
        @IBrowserWorkbenchEnvironmentService
        private readonly environmentService: IBrowserWorkbenchEnvironmentService
    ) {
        super();

        this.registerGlobalActivityActions();
    }

    private registerGlobalActivityActions(): void {
        const quality = this.productService.quality;
        const productQualityChangeHandler = this.environmentService.options?.productQualityChangeHandler;
        if (productQualityChangeHandler && (quality === 'stable' || quality === 'insider')) {
            const newQuality = quality === 'stable' ? 'insider' : 'stable';
            const commandId = `update.switchQuality.${newQuality}`;
            const isSwitchingToInsiders = newQuality === 'insider';
            this._register(
                registerAction2(
                    class SwitchQuality extends Action2 {
                        constructor() {
                            super({
                                id: commandId,
                                title: isSwitchingToInsiders
                                    ? nls.localize('switchToInsiders', 'Switch to Insiders Version...')
                                    : nls.localize('switchToStable', 'Switch to Stable Version...'),
                                precondition: IsWebContext,
                                menu: { id: MenuId.GlobalActivity, when: IsWebContext, group: '7_update' }
                            });
                        }

                        async run(accessor: ServicesAccessor): Promise<void> {
                            const dialogService = accessor.get(IDialogService);
                            const userDataSyncEnablementService = accessor.get(IUserDataSyncEnablementService);
                            const userDataSyncStoreManagementService = accessor.get(
                                IUserDataSyncStoreManagementService
                            );
                            const storageService = accessor.get(IStorageService);
                            const userDataSyncWorkbenchService = accessor.get(IUserDataSyncWorkbenchService);
                            const userDataSyncService = accessor.get(IUserDataSyncService);
                            const notificationService = accessor.get(INotificationService);

                            try {
                                const selectSettingsSyncServiceDialogShownKey =
                                    'switchQuality.selectSettingsSyncServiceDialogShown';
                                const userDataSyncStore = userDataSyncStoreManagementService.userDataSyncStore;
                                let userDataSyncStoreType: UserDataSyncStoreType | undefined;
                                if (
                                    userDataSyncStore &&
                                    isSwitchingToInsiders &&
                                    userDataSyncEnablementService.isEnabled() &&
                                    !storageService.getBoolean(
                                        selectSettingsSyncServiceDialogShownKey,
                                        StorageScope.APPLICATION,
                                        false
                                    )
                                ) {
                                    userDataSyncStoreType = await this.selectSettingsSyncService(dialogService);
                                    if (!userDataSyncStoreType) {
                                        return;
                                    }
                                    storageService.store(
                                        selectSettingsSyncServiceDialogShownKey,
                                        true,
                                        StorageScope.APPLICATION,
                                        StorageTarget.USER
                                    );
                                    if (userDataSyncStoreType === 'stable') {
                                        // Update the stable service type in the current window, so that it uses stable service after switched to insiders version (after reload).
                                        await userDataSyncStoreManagementService.switch(userDataSyncStoreType);
                                    }
                                }

                                const res = await dialogService.confirm({
                                    type: 'info',
                                    message: nls.localize(
                                        'relaunchMessage',
                                        'Changing the version requires a reload to take effect'
                                    ),
                                    detail:
                                        newQuality === 'insider'
                                            ? nls.localize(
                                                  'relaunchDetailInsiders',
                                                  'Press the reload button to switch to the Insiders version of VS Code.'
                                              )
                                            : nls.localize(
                                                  'relaunchDetailStable',
                                                  'Press the reload button to switch to the Stable version of VS Code.'
                                              ),
                                    primaryButton: nls.localize(
                                        { key: 'reload', comment: ['&& denotes a mnemonic'] },
                                        '&&Reload'
                                    )
                                });

                                if (res.confirmed) {
                                    const promises: Promise<unknown>[] = [];

                                    // If sync is happening wait until it is finished before reload
                                    if (userDataSyncService.status === SyncStatus.Syncing) {
                                        promises.push(
                                            Event.toPromise(
                                                Event.filter(
                                                    userDataSyncService.onDidChangeStatus,
                                                    (status) => status !== SyncStatus.Syncing
                                                )
                                            )
                                        );
                                    }

                                    // If user chose the sync service then synchronise the store type option in insiders service, so that other clients using insiders service are also updated.
                                    if (isSwitchingToInsiders && userDataSyncStoreType) {
                                        promises.push(userDataSyncWorkbenchService.synchroniseUserDataSyncStoreType());
                                    }

                                    await Promises.settled(promises);

                                    productQualityChangeHandler(newQuality);
                                } else {
                                    // Reset
                                    if (userDataSyncStoreType) {
                                        storageService.remove(
                                            selectSettingsSyncServiceDialogShownKey,
                                            StorageScope.APPLICATION
                                        );
                                    }
                                }
                            } catch (error) {
                                notificationService.error(error instanceof Error ? error : String(error));
                            }
                        }

                        private async selectSettingsSyncService(
                            dialogService: IDialogService
                        ): Promise<UserDataSyncStoreType | undefined> {
                            const { result } = await dialogService.prompt<UserDataSyncStoreType>({
                                type: Severity.Info,
                                message: nls.localize(
                                    'selectSyncService.message',
                                    'Choose the settings sync service to use after changing the version'
                                ),
                                detail: nls.localize(
                                    'selectSyncService.detail',
                                    'The Insiders version of VS Code will synchronize your settings, keybindings, extensions, snippets and UI State using separate insiders settings sync service by default.'
                                ),
                                buttons: [
                                    {
                                        label: nls.localize(
                                            { key: 'use insiders', comment: ['&& denotes a mnemonic'] },
                                            '&&Insiders'
                                        ),
                                        run: () => 'insiders'
                                    },
                                    {
                                        label: nls.localize(
                                            { key: 'use stable', comment: ['&& denotes a mnemonic'] },
                                            '&&Stable (current)'
                                        ),
                                        run: () => 'stable'
                                    }
                                ],
                                cancelButton: true
                            });
                            return result;
                        }
                    }
                )
            );
        }
    }
}

export class DefaultAccountUpdateContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.defaultAccountUpdate';

    private static readonly STORAGE_KEY = 'update/internalOrg';
    #internalOrg: string | undefined = undefined;
    private throttler: Throttler = this._register(new Throttler());

    constructor(
        @IUpdateService private readonly updateService: IUpdateService,
        @IDefaultAccountService
        private readonly defaultAccountService: IDefaultAccountService,
        @IStorageService private readonly storageService: IStorageService
    ) {
        super();

        if (isWeb) {
            return; // Electron only
        }

        this.#internalOrg = this.storageService.get(
            DefaultAccountUpdateContribution.STORAGE_KEY,
            StorageScope.APPLICATION,
            undefined
        );
        this.throttler.queue(() => this.updateService.setInternalOrg(this.#internalOrg))?.catch(onUnexpectedError);

        // Check on startup
        this.refresh();

        // Listen for account changes
        this._register(this.defaultAccountService.onDidChangeDefaultAccount(() => this.refresh()));
    }

    private refresh(): void {
        this.throttler.queue(() => this.doRefresh())?.catch(onUnexpectedError);
    }

    private async doRefresh(): Promise<void> {
        try {
            const defaultAccount = await this.defaultAccountService.getDefaultAccount();
            const internalOrg = getInternalOrg(defaultAccount?.entitlementsData?.organization_login_list);

            if (internalOrg === this.#internalOrg) {
                return;
            }

            this.#internalOrg = internalOrg;
            await this.updateService.setInternalOrg(this.#internalOrg);

            if (this.#internalOrg) {
                this.storageService.store(
                    DefaultAccountUpdateContribution.STORAGE_KEY,
                    internalOrg,
                    StorageScope.APPLICATION,
                    StorageTarget.MACHINE
                );
            } else {
                this.storageService.remove(DefaultAccountUpdateContribution.STORAGE_KEY, StorageScope.APPLICATION);
            }
        } catch {
            // Silently ignore errors - if we can't get the account, we don't disable background updates
        }
    }
}
