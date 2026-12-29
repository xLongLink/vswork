/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceTimeout } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { assertReturnsDefined } from '@vswork/core/common/types.js';
import { URI } from '@vswork/core/common/uri.js';
import { validatedIpcMain } from '@vswork/core/parts/ipc/electron-main/ipcMain.js';
import { app, BrowserWindow, Event as IpcEvent } from 'electron';

import { createDecorator } from '../../instantiation/common/instantiation.js';
import { ILogService } from '../../log/common/log.js';
import { UtilityProcess } from '../../utilityProcess/electron-main/utilityProcess.js';
import { ICodeWindow } from '../../window/electron-main/window.js';
import { getAllWindowsExcludingOffscreen, IWindowsMainService } from '../../windows/electron-main/windows.js';
import { isSingleFolderWorkspaceIdentifier, isWorkspaceIdentifier } from '../../workspace/common/workspace.js';
import { IWorkspacesManagementMainService } from '../../workspaces/electron-main/workspacesManagementMainService.js';
import {
    IDiagnosticInfoOptions,
    IGPULogMessage,
    IMainProcessDiagnostics,
    IProcessDiagnostics,
    IRemoteDiagnosticError,
    IRemoteDiagnosticInfo,
    IWindowDiagnostics
} from '../common/diagnostics.js';

export const ID = 'diagnosticsMainService';
export const IDiagnosticsMainService = createDecorator<IDiagnosticsMainService>(ID);

export interface IRemoteDiagnosticOptions {
    includeProcesses?: boolean;
    includeWorkspaceMetadata?: boolean;
}

export interface IDiagnosticsMainService {
    readonly _serviceBrand: undefined;
    getRemoteDiagnostics(
        options: IRemoteDiagnosticOptions
    ): Promise<(IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]>;
    getMainDiagnostics(): Promise<IMainProcessDiagnostics>;
}

export class DiagnosticsMainService implements IDiagnosticsMainService {
    declare readonly _serviceBrand: undefined;

    constructor(
        @IWindowsMainService
        private readonly windowsMainService: IWindowsMainService,
        @IWorkspacesManagementMainService
        private readonly workspacesManagementMainService: IWorkspacesManagementMainService,
        @ILogService private readonly logService: ILogService
    ) {}

    async getRemoteDiagnostics(
        options: IRemoteDiagnosticOptions
    ): Promise<(IRemoteDiagnosticInfo | IRemoteDiagnosticError)[]> {
        const windows = this.windowsMainService.getWindows();
        const diagnostics: Array<IRemoteDiagnosticInfo | IRemoteDiagnosticError | undefined> = await Promise.all(
            windows.map(async (window) => {
                const remoteAuthority = window.remoteAuthority;
                if (!remoteAuthority) {
                    return undefined;
                }

                const replyChannel = `vscode:getDiagnosticInfoResponse${window.id}`;
                const args: IDiagnosticInfoOptions = {
                    includeProcesses: options.includeProcesses,
                    folders: options.includeWorkspaceMetadata ? await this.getFolderURIs(window) : undefined
                };

                const reply = Promise.withResolvers<IRemoteDiagnosticInfo | IRemoteDiagnosticError>();
                const onReply = (_: IpcEvent, data?: IRemoteDiagnosticInfo | IRemoteDiagnosticError) => {
                    reply.resolve(
                        data ?? {
                            hostName: remoteAuthority,
                            errorMessage: `Unable to resolve connection to '${remoteAuthority}'.`
                        }
                    );
                };
                validatedIpcMain.on(replyChannel, onReply);
                try {
                    window.sendWhenReady('vscode:getDiagnosticInfo', CancellationToken.None, { replyChannel, args });
                    return (
                        (await raceTimeout(reply.promise, 5000)) ?? {
                            hostName: remoteAuthority,
                            errorMessage: `Connection to '${remoteAuthority}' could not be established`
                        }
                    );
                } finally {
                    validatedIpcMain.removeListener(replyChannel, onReply);
                }
            })
        );

        return diagnostics.filter((x): x is IRemoteDiagnosticInfo | IRemoteDiagnosticError => !!x);
    }

    async getMainDiagnostics(): Promise<IMainProcessDiagnostics> {
        this.logService.trace('Received request for main process info from other instance.');

        const windows: IWindowDiagnostics[] = [];
        for (const window of getAllWindowsExcludingOffscreen()) {
            const codeWindow = this.windowsMainService.getWindowById(window.id);
            if (codeWindow) {
                windows.push(await this.codeWindowToInfo(codeWindow));
            } else {
                windows.push(this.browserWindowToInfo(window));
            }
        }

        const pidToNames: IProcessDiagnostics[] = [];
        for (const { pid, name } of UtilityProcess.getAll()) {
            pidToNames.push({ pid, name });
        }

        type AppWithGPULogMethod = typeof app & { getGPULogMessages(): IGPULogMessage[] };

        let gpuLogMessages: IGPULogMessage[] = [];
        const customApp = app as AppWithGPULogMethod;
        if (typeof customApp.getGPULogMessages === 'function') {
            gpuLogMessages = customApp.getGPULogMessages();
        }

        return {
            mainPID: process.pid,
            mainArguments: process.argv.slice(1),
            windows,
            pidToNames,
            screenReader: !!app.accessibilitySupportEnabled,
            gpuFeatureStatus: { ...app.getGPUFeatureStatus() },
            gpuLogMessages
        };
    }

    private async codeWindowToInfo(window: ICodeWindow): Promise<IWindowDiagnostics> {
        const folderURIs = await this.getFolderURIs(window);
        const win = assertReturnsDefined(window.win);

        return this.browserWindowToInfo(win, folderURIs, window.remoteAuthority);
    }

    private browserWindowToInfo(
        window: BrowserWindow,
        folderURIs: URI[] = [],
        remoteAuthority?: string
    ): IWindowDiagnostics {
        return {
            id: window.id,
            pid: window.webContents.getOSProcessId(),
            title: window.getTitle(),
            folderURIs,
            remoteAuthority
        };
    }

    private async getFolderURIs(window: ICodeWindow): Promise<URI[]> {
        const folderURIs: URI[] = [];

        const workspace = window.openedWorkspace;
        if (isSingleFolderWorkspaceIdentifier(workspace)) {
            folderURIs.push(workspace.uri);
        } else if (isWorkspaceIdentifier(workspace)) {
            const resolvedWorkspace = await this.workspacesManagementMainService.resolveLocalWorkspace(
                workspace.configPath
            ); // workspace folders can only be shown for local (resolved) workspaces
            if (resolvedWorkspace) {
                const rootFolders = resolvedWorkspace.folders;
                rootFolders.forEach((root) => {
                    folderURIs.push(root.uri);
                });
            }
        }

        return folderURIs;
    }
}
