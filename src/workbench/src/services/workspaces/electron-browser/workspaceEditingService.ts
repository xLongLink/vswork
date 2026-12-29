/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError, toError } from '@vswork/core/common/errors.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import { basename } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ConfigurationTarget } from '@vswork/platform/configuration/common/configuration.js';
import { IDialogService, IFileDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { ILabelService, Verbosity } from '@vswork/platform/label/common/label.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { INotificationService, Severity } from '@vswork/platform/notification/common/notification.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IUriIdentityService } from '@vswork/platform/uriIdentity/common/uriIdentity.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import { IWorkspaceFolderLocationService } from '@vswork/platform/workspace/common/folderLocations.js';
import {
    hasWorkspaceFileExtension,
    isUntitledWorkspace,
    isWorkspaceIdentifier,
    IWorkspaceContextService,
    toWorkspaceIdentifier
} from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustEnablementService,
    IWorkspaceTrustManagementService
} from '@vswork/platform/workspace/common/workspaceTrust.js';
import { IWorkspacesService } from '@vswork/platform/workspaces/common/workspaces.js';

import { IAgentsModeService } from '../../agentsMode/common/agentsMode.js';
import {
    IEditableWorkspaceContextService,
    IWorkbenchConfigurationService
} from '../../configuration/common/configuration.js';
import { IJSONEditingService } from '../../configuration/common/jsonEditing.js';
import { INativeWorkbenchEnvironmentService } from '../../environment/electron-browser/environmentService.js';
import { IExtensionService } from '../../extensions/common/extensions.js';
import { IHostService } from '../../host/browser/host.js';
import { ILifecycleService, ShutdownReason } from '../../lifecycle/common/lifecycle.js';
import { ITextFileService } from '../../textfile/common/textfiles.js';
import { IUserDataProfileService } from '../../userDataProfile/common/userDataProfile.js';
import { IWorkingCopyBackupService } from '../../workingCopy/common/workingCopyBackup.js';
import { WorkingCopyBackupService } from '../../workingCopy/common/workingCopyBackupService.js';
import { AbstractWorkspaceEditingService } from '../browser/abstractWorkspaceEditingService.js';
import { IWorkspaceEditingService } from '../common/workspaceEditing.js';

export class NativeWorkspaceEditingService extends AbstractWorkspaceEditingService {
    constructor(
        @IJSONEditingService jsonEditingService: IJSONEditingService,
        @IWorkspaceContextService contextService: IEditableWorkspaceContextService,
        @INativeHostService private nativeHostService: INativeHostService,
        @IWorkbenchConfigurationService
        configurationService: IWorkbenchConfigurationService,
        @IStorageService private storageService: IStorageService,
        @IExtensionService private extensionService: IExtensionService,
        @IWorkingCopyBackupService
        private workingCopyBackupService: IWorkingCopyBackupService,
        @INotificationService notificationService: INotificationService,
        @ICommandService commandService: ICommandService,
        @IFileService fileService: IFileService,
        @ITextFileService textFileService: ITextFileService,
        @IWorkspacesService workspacesService: IWorkspacesService,
        @INativeWorkbenchEnvironmentService
        environmentService: INativeWorkbenchEnvironmentService,
        @IFileDialogService fileDialogService: IFileDialogService,
        @IDialogService dialogService: IDialogService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @ILabelService private readonly labelService: ILabelService,
        @IHostService hostService: IHostService,
        @IUriIdentityService uriIdentityService: IUriIdentityService,
        @IWorkspaceTrustManagementService
        workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @IUserDataProfilesService userDataProfilesService: IUserDataProfilesService,
        @IUserDataProfileService userDataProfileService: IUserDataProfileService,
        @ILogService logService: ILogService,
        @IWorkspaceFolderLocationService
        workspaceFolderLocationService: IWorkspaceFolderLocationService,
        @IWorkspaceTrustEnablementService
        workspaceTrustEnablementService: IWorkspaceTrustEnablementService,
        @IAgentsModeService private readonly agentsModeService: IAgentsModeService
    ) {
        super(
            jsonEditingService,
            contextService,
            configurationService,
            notificationService,
            commandService,
            fileService,
            textFileService,
            workspacesService,
            environmentService,
            fileDialogService,
            dialogService,
            hostService,
            uriIdentityService,
            workspaceTrustManagementService,
            userDataProfilesService,
            userDataProfileService,
            logService,
            workspaceFolderLocationService,
            workspaceTrustEnablementService
        );

        this.registerListeners();
    }

    private registerListeners(): void {
        this._register(
            this.lifecycleService.onBeforeShutdown((e) => {
                const saveOperation = this.saveUntitledBeforeShutdown(e.reason);
                e.veto(saveOperation, 'veto.untitledWorkspace');
            })
        );
    }

    private async saveUntitledBeforeShutdown(reason: ShutdownReason): Promise<boolean> {
        if (reason !== ShutdownReason.LOAD && reason !== ShutdownReason.CLOSE) {
            return false; // only interested when window is closing or loading
        }

        const workspaceIdentifier = this.getCurrentWorkspaceIdentifier();
        if (!workspaceIdentifier || !isUntitledWorkspace(workspaceIdentifier.configPath, this.environmentService)) {
            return false; // only care about untitled workspaces to ask for saving
        }

        const windowCount = await this.nativeHostService.getWindowCount();
        if (reason === ShutdownReason.CLOSE && !isMacintosh && windowCount === 1) {
            return false; // Windows/Linux: quits when last window is closed, so do not ask then
        }

        const confirmSaveUntitledWorkspace =
            this.configurationService.getValue<boolean>('window.confirmSaveUntitledWorkspace') !== false;
        if (!confirmSaveUntitledWorkspace) {
            await this.workspacesService.deleteUntitledWorkspace(workspaceIdentifier);

            return false; // no confirmation configured
        }

        let canceled = false;
        const { result, checkboxChecked } = await this.dialogService.prompt<boolean>({
            type: Severity.Warning,
            message: localize('saveWorkspaceMessage', 'Do you want to save your workspace configuration as a file?'),
            detail: localize('saveWorkspaceDetail', 'Save your workspace if you plan to open it again.'),
            buttons: [
                {
                    label: localize({ key: 'save', comment: ['&& denotes a mnemonic'] }, '&&Save'),
                    run: async () => {
                        const newWorkspacePath = await this.pickNewWorkspacePath();
                        if (!newWorkspacePath || !hasWorkspaceFileExtension(newWorkspacePath)) {
                            return true; // keep veto if no target was provided
                        }

                        try {
                            await this.saveWorkspaceAs(workspaceIdentifier, newWorkspacePath);

                            // Make sure to add the new workspace to the history to find it again
                            const newWorkspaceIdentifier =
                                await this.workspacesService.getWorkspaceIdentifier(newWorkspacePath);
                            await this.workspacesService.addRecentlyOpened([
                                {
                                    label: this.labelService.getWorkspaceLabel(newWorkspaceIdentifier, {
                                        verbose: Verbosity.LONG
                                    }),
                                    workspace: newWorkspaceIdentifier,
                                    remoteAuthority: this.environmentService.remoteAuthority // remember whether this was a remote window
                                }
                            ]);

                            // Delete the untitled one
                            await this.workspacesService.deleteUntitledWorkspace(workspaceIdentifier);
                        } catch {
                            // ignore
                        }

                        return false;
                    }
                },
                {
                    label: localize({ key: 'doNotSave', comment: ['&& denotes a mnemonic'] }, "Do&&n't Save"),
                    run: async () => {
                        await this.workspacesService.deleteUntitledWorkspace(workspaceIdentifier);

                        return false;
                    }
                }
            ],
            cancelButton: {
                run: () => {
                    canceled = true;

                    return true; // veto
                }
            },
            checkbox: { label: localize('doNotAskAgain', 'Always discard untitled workspaces without asking') }
        });

        if (!canceled && checkboxChecked) {
            await this.configurationService.updateValue(
                'window.confirmSaveUntitledWorkspace',
                false,
                ConfigurationTarget.USER
            );
        }

        return result;
    }

    override async isValidTargetWorkspacePath(workspaceUri: URI): Promise<boolean> {
        const windows = await this.nativeHostService.getWindows({ includeAuxiliaryWindows: false });

        // Prevent overwriting a workspace that is currently opened in another window
        if (
            windows.some(
                (window) =>
                    isWorkspaceIdentifier(window.workspace) &&
                    this.uriIdentityService.extUri.isEqual(window.workspace.configPath, workspaceUri)
            )
        ) {
            await this.dialogService.info(
                localize('workspaceOpenedMessage', "Unable to save workspace '{0}'", basename(workspaceUri)),
                localize(
                    'workspaceOpenedDetail',
                    'The workspace is already opened in another window. Please close that window first and then try again.'
                )
            );

            return false;
        }

        return true; // OK
    }

    /**
     * Leaves Agents mode, if the window is in it, and returns how to go back into it when the window does not enter the
     * new workspace after all: entering initializes the configuration with the new workspace before the main process can
     * decline it, so going back shows the window's own workspace again.
     */
    private async leaveAgentsMode(): Promise<() => Promise<void>> {
        if (!this.agentsModeService.isActive) {
            return async () => {};
        }
        await this.agentsModeService.setActive(false);
        return async () => {
            try {
                await this.agentsModeService.reenter();
            } catch (error) {
                this.logService.error(toError(error));
            }
        };
    }

    async enterWorkspace(workspaceUri: URI): Promise<void> {
        const stopped = await this.extensionService.stopExtensionHosts(
            localize('restartExtensionHost.reason', 'Opening a multi-root workspace')
        );
        if (!stopped) {
            return;
        }

        let restoreAgentsMode: (() => Promise<void>) | undefined;
        let entered = false;
        try {
            // The window shows its own workspace again before it enters the new one
            restoreAgentsMode = await this.leaveAgentsMode();

            const oldWorkspace = toWorkspaceIdentifier(this.contextService.getWorkspace());
            const enterWorkspace = async () => {
                const result = await this.doEnterWorkspace(workspaceUri);
                if (result) {
                    entered = true;

                    // Migrate storage to new workspace
                    await this.storageService.switch(result.workspace, true /* preserve data */);

                    // Reinitialize backup service
                    if (this.workingCopyBackupService instanceof WorkingCopyBackupService) {
                        const newBackupWorkspaceHome = result.backupPath
                            ? URI.file(result.backupPath).with({
                                  scheme: this.environmentService.userRoamingDataHome.scheme
                              })
                            : undefined;
                        this.workingCopyBackupService.reinitialize(newBackupWorkspaceHome);
                    }
                }

                return result;
            };
            const result =
                this.workingCopyBackupService instanceof WorkingCopyBackupService
                    ? await this.workingCopyBackupService.withBackupPathTransition(enterWorkspace)
                    : await enterWorkspace();
            if (result) {
                // Fire event to allow participants to join
                await this.fireDidEnterWorkspace(oldWorkspace, result.workspace);
            } else {
                await restoreAgentsMode(); // the window stays in its workspace
            }
        } catch (error) {
            // Once the main process entered the new workspace, the window must not go back into the mode of the old one
            if (!entered) {
                await restoreAgentsMode?.();
            }
            try {
                await this.extensionService.startExtensionHosts();
            } catch (restartError) {
                this.logService.error(toError(restartError));
            }
            throw error;
        }

        // TODO@aeschli: workaround until restarting works
        if (this.environmentService.remoteAuthority) {
            this.hostService.reload()?.catch(onUnexpectedError);
        }

        // Restart the extension host: entering a workspace means a new location for
        // storage and potentially a change in the workspace.rootPath property.
        else {
            this.extensionService.startExtensionHosts()?.catch(onUnexpectedError);
        }
    }
}

registerSingleton(IWorkspaceEditingService, NativeWorkspaceEditingService, InstantiationType.Delayed);
