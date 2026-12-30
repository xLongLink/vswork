/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveWindow } from '@vswork/core/browser/dom.js';
import { Schemas } from '@vswork/core/common/network.js';
import { URI } from '@vswork/core/common/uri.js';
import { OpenDialogOptions, SaveDialogOptions } from '@vswork/core/parts/sandbox/common/electronTypes.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { ILanguageService } from '@vswork/editor/common/languages/language.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    IDialogService,
    IFileDialogService,
    INativeOpenDialogOptions,
    IOpenDialogOptions,
    IPickAndOpenOptions,
    ISaveDialogOptions
} from '@vswork/platform/dialogs/common/dialogs.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { INativeHostOptions, INativeHostService } from '@vswork/platform/native/common/native.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';
import { IWorkspacesService } from '@vswork/platform/workspaces/common/workspaces.js';

import { IEditorService } from '../../editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../environment/common/environmentService.js';
import { IHistoryService } from '../../history/common/history.js';
import { IHostService } from '../../host/browser/host.js';
import { IPathService } from '../../path/common/pathService.js';
import { IRemoteAgentService } from '../../remote/common/remoteAgentService.js';
import { AbstractFileDialogService } from '../browser/abstractFileDialogService.js';

export class FileDialogService extends AbstractFileDialogService implements IFileDialogService {
    constructor(
        @IHostService hostService: IHostService,
        @IWorkspaceContextService contextService: IWorkspaceContextService,
        @IHistoryService historyService: IHistoryService,
        @IWorkbenchEnvironmentService
        environmentService: IWorkbenchEnvironmentService,
        @IInstantiationService instantiationService: IInstantiationService,
        @IConfigurationService configurationService: IConfigurationService,
        @IFileService fileService: IFileService,
        @IOpenerService openerService: IOpenerService,
        @INativeHostService private readonly nativeHostService: INativeHostService,
        @IDialogService dialogService: IDialogService,
        @ILanguageService languageService: ILanguageService,
        @IWorkspacesService workspacesService: IWorkspacesService,
        @ILabelService labelService: ILabelService,
        @IPathService pathService: IPathService,
        @ICommandService commandService: ICommandService,
        @IEditorService editorService: IEditorService,
        @ICodeEditorService codeEditorService: ICodeEditorService,
        @ILogService logService: ILogService,
        @IRemoteAgentService remoteAgentService: IRemoteAgentService
    ) {
        super(
            hostService,
            contextService,
            historyService,
            environmentService,
            instantiationService,
            configurationService,
            fileService,
            openerService,
            dialogService,
            languageService,
            workspacesService,
            labelService,
            pathService,
            commandService,
            editorService,
            codeEditorService,
            logService,
            remoteAgentService
        );
    }

    private toNativeOpenDialogOptions(options: IPickAndOpenOptions): INativeOpenDialogOptions {
        return {
            forceNewWindow: options.forceNewWindow,
            telemetryExtraData: options.telemetryExtraData,
            defaultPath: options.defaultUri?.fsPath
        };
    }

    private shouldUseSimplified(schema: string): { useSimplified: boolean; isSetting: boolean } {
        const setting = this.configurationService.getValue('files.simpleDialog.enable') === true;
        const newWindowSetting = this.configurationService.getValue('window.openFilesInNewWindow') === 'on';
        return {
            // - Only real files can be shown in the native file picker
            // - If the simple file dialog is enabled
            // - driver automation (like smoke tests) can use the simple file dialog but not native
            useSimplified:
                (schema !== Schemas.file && schema !== Schemas.vscodeUserData) ||
                setting ||
                !!this.environmentService.enableSmokeTestDriver,
            isSetting: newWindowSetting
        };
    }

    async pickFileFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        const shouldUseSimplified = this.shouldUseSimplified(schema);
        if (shouldUseSimplified.useSimplified) {
            return this.pickFileFolderAndOpenSimplified(schema, options, shouldUseSimplified.isSetting);
        }
        return this.nativeHostService.pickFileFolderAndOpen(this.toNativeOpenDialogOptions(options));
    }

    async pickFileAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFilePath(schema);
        }

        const shouldUseSimplified = this.shouldUseSimplified(schema);
        if (shouldUseSimplified.useSimplified) {
            return this.pickFileAndOpenSimplified(schema, options, shouldUseSimplified.isSetting);
        }
        return this.nativeHostService.pickFileAndOpen(this.toNativeOpenDialogOptions(options));
    }

    async pickFolderAndOpen(options: IPickAndOpenOptions): Promise<void> {
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultFolderPath(schema);
        }

        if (this.shouldUseSimplified(schema).useSimplified) {
            return this.pickFolderAndOpenSimplified(schema, options);
        }
        return this.nativeHostService.pickFolderAndOpen(this.toNativeOpenDialogOptions(options));
    }

    async pickWorkspaceAndOpen(options: IPickAndOpenOptions): Promise<void> {
        options.availableFileSystems = this.getWorkspaceAvailableFileSystems(options);
        const schema = this.getFileSystemSchema(options);

        if (!options.defaultUri) {
            options.defaultUri = await this.defaultWorkspacePath(schema);
        }

        if (this.shouldUseSimplified(schema).useSimplified) {
            return this.pickWorkspaceAndOpenSimplified(schema, options);
        }
        return this.nativeHostService.pickWorkspaceAndOpen(this.toNativeOpenDialogOptions(options));
    }

    async pickFileToSave(defaultUri: URI, availableFileSystems?: string[]): Promise<URI | undefined> {
        const schema = this.getFileSystemSchema({ defaultUri, availableFileSystems });
        const options = this.getPickFileToSaveDialogOptions(defaultUri, availableFileSystems);
        if (this.shouldUseSimplified(schema).useSimplified) {
            return this.pickFileToSaveSimplified(schema, options);
        } else {
            const result = await this.nativeHostService.showSaveDialog(this.toNativeSaveDialogOptions(options));
            if (result && !result.canceled && result.filePath) {
                const uri = URI.file(result.filePath);

                this.addFileToRecentlyOpened(uri);

                return uri;
            }
        }
        return undefined;
    }

    private toNativeSaveDialogOptions(options: ISaveDialogOptions): SaveDialogOptions & INativeHostOptions {
        options.defaultUri = options.defaultUri ? URI.file(options.defaultUri.path) : undefined;
        return {
            defaultPath: options.defaultUri?.fsPath,
            buttonLabel: typeof options.saveLabel === 'string' ? options.saveLabel : options.saveLabel?.withMnemonic,
            filters: options.filters,
            title: options.title,
            targetWindowId: getActiveWindow().vscodeWindowId
        };
    }

    async showSaveDialog(options: ISaveDialogOptions): Promise<URI | undefined> {
        const schema = this.getFileSystemSchema(options);
        if (this.shouldUseSimplified(schema).useSimplified) {
            return this.showSaveDialogSimplified(schema, options);
        }

        options.defaultUri ??= await this.defaultFilePath(schema);
        const result = await this.nativeHostService.showSaveDialog(this.toNativeSaveDialogOptions(options));
        if (result && !result.canceled && result.filePath) {
            return URI.file(result.filePath);
        }

        return undefined;
    }

    async showOpenDialog(options: IOpenDialogOptions): Promise<URI[] | undefined> {
        const schema = this.getFileSystemSchema(options);
        if (this.shouldUseSimplified(schema).useSimplified) {
            return this.showOpenDialogSimplified(schema, options);
        }

        options.defaultUri ??=
            options.canSelectFolders && !options.canSelectFiles
                ? await this.defaultFolderPath(schema)
                : await this.defaultFilePath(schema);

        const newOptions: OpenDialogOptions & { properties: string[] } & INativeHostOptions = {
            title: options.title,
            defaultPath: options.defaultUri?.fsPath,
            buttonLabel: typeof options.openLabel === 'string' ? options.openLabel : options.openLabel?.withMnemonic,
            filters: options.filters,
            properties: [],
            targetWindowId: getActiveWindow().vscodeWindowId
        };

        newOptions.properties.push('createDirectory');

        if (options.canSelectFiles) {
            newOptions.properties.push('openFile');
        }

        if (options.canSelectFolders) {
            newOptions.properties.push('openDirectory');
        }

        if (options.canSelectMany) {
            newOptions.properties.push('multiSelections');
        }

        const result = await this.nativeHostService.showOpenDialog(newOptions);
        return result && Array.isArray(result.filePaths) && result.filePaths.length > 0
            ? result.filePaths.map((path) => URI.file(path))
            : undefined;
    }
}

registerSingleton(IFileDialogService, FileDialogService, InstantiationType.Delayed);
