/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TerminateResponseCode } from '@vswork/core/common/processes.js';
import * as semver from '@vswork/core/common/semver/semver.js';
import * as nls from '@vswork/core/nls.js';
import { IModelService } from '@vswork/editor/common/services/model.js';
import { ITextModelService } from '@vswork/editor/common/services/resolverService.js';
import { IAccessibilitySignalService } from '@vswork/platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IConfirmationResult, IDialogService } from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IMarkerService } from '@vswork/platform/markers/common/markers.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IProgressService } from '@vswork/platform/progress/common/progress.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { IWorkspaceContextService, IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';
import {
    IWorkspaceTrustManagementService,
    IWorkspaceTrustRequestService
} from '@vswork/platform/workspace/common/workspaceTrust.js';

import { IViewDescriptorService } from '../../../common/views.js';
import { IConfigurationResolverService } from '../../../services/configurationResolver/common/configurationResolver.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { IHostService } from '../../../services/host/browser/host.js';
import { ILifecycleService } from '../../../services/lifecycle/common/lifecycle.js';
import { IOutputService } from '../../../services/output/common/output.js';
import { IPaneCompositePartService } from '../../../services/panecomposite/browser/panecomposite.js';
import { IPathService } from '../../../services/path/common/pathService.js';
import { IPreferencesService } from '../../../services/preferences/common/preferences.js';
import { IRemoteAgentService } from '../../../services/remote/common/remoteAgentService.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { IViewsService } from '../../../services/views/common/viewsService.js';
import { IWorkspaceEditingService } from '../../../services/workspaces/common/workspaceEditing.js';
import { IChatService } from '../../chat/common/chatService/chatService.js';
import { IChatAgentService } from '../../chat/common/participants/chatAgents.js';
import { ITerminalGroupService, ITerminalService } from '../../terminal/browser/terminal.js';
import { ITerminalProfileResolverService } from '../../terminal/common/terminal.js';
import { AbstractTaskService } from '../browser/abstractTaskService.js';
import { TerminalTaskSystem } from '../browser/terminalTaskSystem.js';
import * as TaskConfig from '../common/taskConfiguration.js';
import { ExecutionEngine } from '../common/tasks.js';
import { ITaskFilter, ITaskService } from '../common/taskService.js';
import { ITaskSystem } from '../common/taskSystem.js';

interface IWorkspaceFolderConfigurationResult {
    workspaceFolder: IWorkspaceFolder;
    config: TaskConfig.IExternalTaskRunnerConfiguration | undefined;
    hasErrors: boolean;
}

export class TaskService extends AbstractTaskService {
    constructor(
        @IConfigurationService configurationService: IConfigurationService,
        @IMarkerService markerService: IMarkerService,
        @IOutputService outputService: IOutputService,
        @IPaneCompositePartService paneCompositeService: IPaneCompositePartService,
        @IViewsService viewsService: IViewsService,
        @ICommandService commandService: ICommandService,
        @IEditorService editorService: IEditorService,
        @IFileService fileService: IFileService,
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @ITelemetryService telemetryService: ITelemetryService,
        @ITextFileService textFileService: ITextFileService,
        @ILifecycleService lifecycleService: ILifecycleService,
        @IModelService modelService: IModelService,
        @IExtensionService extensionService: IExtensionService,
        @IQuickInputService quickInputService: IQuickInputService,
        @IConfigurationResolverService
        configurationResolverService: IConfigurationResolverService,
        @ITerminalService terminalService: ITerminalService,
        @ITerminalGroupService terminalGroupService: ITerminalGroupService,
        @IStorageService storageService: IStorageService,
        @IProgressService progressService: IProgressService,
        @IOpenerService openerService: IOpenerService,
        @IDialogService dialogService: IDialogService,
        @INotificationService notificationService: INotificationService,
        @IContextKeyService contextKeyService: IContextKeyService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @ITerminalProfileResolverService
        terminalProfileResolverService: ITerminalProfileResolverService,
        @IPathService pathService: IPathService,
        @ITextModelService textModelResolverService: ITextModelService,
        @IPreferencesService preferencesService: IPreferencesService,
        @IViewDescriptorService viewDescriptorService: IViewDescriptorService,
        @IWorkspaceTrustRequestService
        workspaceTrustRequestService: IWorkspaceTrustRequestService,
        @IWorkspaceTrustManagementService
        workspaceTrustManagementService: IWorkspaceTrustManagementService,
        @ILogService logService: ILogService,
        @IThemeService themeService: IThemeService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IAccessibilitySignalService
        accessibilitySignalService: IAccessibilitySignalService,
        @IChatService _chatService: IChatService,
        @IChatAgentService _chatAgentService: IChatAgentService,
        @IHostService _hostService: IHostService,
        @IWorkspaceEditingService workspaceEditingService: IWorkspaceEditingService
    ) {
        super(
            configurationService,
            markerService,
            outputService,
            paneCompositeService,
            viewsService,
            commandService,
            editorService,
            fileService,
            contextService,
            telemetryService,
            textFileService,
            modelService,
            extensionService,
            quickInputService,
            configurationResolverService,
            terminalService,
            terminalGroupService,
            storageService,
            progressService,
            openerService,
            dialogService,
            notificationService,
            contextKeyService,
            environmentService,
            terminalProfileResolverService,
            pathService,
            textModelResolverService,
            preferencesService,
            viewDescriptorService,
            workspaceTrustRequestService,
            workspaceTrustManagementService,
            logService,
            themeService,
            lifecycleService,
            remoteAgentService,
            instantiationService,
            _chatService,
            _chatAgentService,
            _hostService,
            workspaceEditingService
        );
        this._register(lifecycleService.onBeforeShutdown((event) => event.veto(this.beforeShutdown(), 'veto.tasks')));
    }

    protected _getTaskSystem(): ITaskSystem {
        if (this._taskSystem) {
            return this._taskSystem;
        }
        const taskSystem = this._createTerminalTaskSystem();
        this._taskSystem = taskSystem;
        this._taskSystemListeners = [
            this._taskSystem.onDidStateChange((event) => {
                this._taskRunningState.set(this._taskSystem!.isActiveSync());
                this._onDidStateChange.fire(event);
            })
        ];
        return this._taskSystem;
    }

    protected _computeLegacyConfiguration(
        workspaceFolder: IWorkspaceFolder
    ): Promise<IWorkspaceFolderConfigurationResult> {
        const { config, hasParseErrors } = this._getConfiguration(workspaceFolder);
        if (hasParseErrors) {
            return Promise.resolve({ workspaceFolder: workspaceFolder, hasErrors: true, config: undefined });
        }
        if (config) {
            return Promise.resolve({ workspaceFolder, config, hasErrors: false });
        } else {
            return Promise.resolve({ workspaceFolder: workspaceFolder, hasErrors: true, config: undefined });
        }
    }

    protected _versionAndEngineCompatible(filter?: ITaskFilter): boolean {
        const range = filter && filter.version ? filter.version : undefined;
        const engine = this.executionEngine;

        return (
            range === undefined ||
            (semver.satisfies('0.1.0', range) && engine === ExecutionEngine.Process) ||
            (semver.satisfies('2.0.0', range) && engine === ExecutionEngine.Terminal)
        );
    }

    public beforeShutdown(): boolean | Promise<boolean> {
        if (!this._taskSystem) {
            return false;
        }
        if (!this._taskSystem.isActiveSync()) {
            return false;
        }
        // The terminal service kills all terminal on shutdown. So there
        // is nothing we can do to prevent this here.
        if (this._taskSystem instanceof TerminalTaskSystem) {
            return false;
        }

        let terminatePromise: Promise<IConfirmationResult>;
        if (this._taskSystem.canAutoTerminate()) {
            terminatePromise = Promise.resolve({ confirmed: true });
        } else {
            terminatePromise = this._dialogService.confirm({
                message: nls.localize(
                    'TaskSystem.runningTask',
                    'There is a task running. Do you want to terminate it?'
                ),
                primaryButton: nls.localize(
                    { key: 'TaskSystem.terminateTask', comment: ['&& denotes a mnemonic'] },
                    '&&Terminate Task'
                )
            });
        }

        return terminatePromise.then((res) => {
            if (res.confirmed) {
                return this._taskSystem!.terminateAll().then(
                    (responses) => {
                        let success = true;
                        let code: TerminateResponseCode | undefined = undefined;
                        for (const response of responses) {
                            success = success && response.success;
                            // We only have a code in the old output runner which only has one task
                            // So we can use the first code.
                            if (code === undefined && response.code !== undefined) {
                                code = response.code;
                            }
                        }
                        if (success) {
                            this._taskSystem = undefined;
                            this._disposeTaskSystemListeners();
                            return false; // no veto
                        } else if (code && code === TerminateResponseCode.ProcessNotFound) {
                            return this._dialogService
                                .confirm({
                                    message: nls.localize(
                                        'TaskSystem.noProcess',
                                        "The launched task doesn't exist anymore. If the task spawned background processes exiting VS Code might result in orphaned processes. To avoid this start the last background process with a wait flag."
                                    ),
                                    primaryButton: nls.localize(
                                        { key: 'TaskSystem.exitAnyways', comment: ['&& denotes a mnemonic'] },
                                        '&&Exit Anyways'
                                    ),
                                    type: 'info'
                                })
                                .then((res) => !res.confirmed);
                        }
                        return true; // veto
                    },
                    (_err) => {
                        return true; // veto
                    }
                );
            }

            return true; // veto
        });
    }
}

registerSingleton(ITaskService, TaskService, InstantiationType.Delayed);
