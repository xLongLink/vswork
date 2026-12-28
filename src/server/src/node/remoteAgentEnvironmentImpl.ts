/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename } from '@vswork/core/common/path.js';
import * as performance from '@vswork/core/common/performance.js';
import * as platform from '@vswork/core/common/platform.js';
import { ProcessItem } from '@vswork/core/common/processes.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { transformOutgoingURIs } from '@vswork/core/common/uriIpc.js';
import { createURITransformer } from '@vswork/core/common/uriTransformer.js';
import { listProcesses } from '@vswork/core/node/ps.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { IDiagnosticInfo, IDiagnosticInfoOptions } from '@vswork/platform/diagnostics/common/diagnostics.js';
import { collectWorkspaceStats, getMachineInfo } from '@vswork/platform/diagnostics/node/diagnosticsService.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IUserDataProfilesService } from '@vswork/platform/userDataProfile/common/userDataProfile.js';
import {
    IGetEnvironmentDataArguments,
    IGetExtensionHostExitInfoArguments,
    IRemoteAgentEnvironmentDTO
} from '@vswork/workbench/services/remote/common/remoteAgentEnvironmentChannel.js';

import { IExtensionHostStatusService } from './extensionHostStatusService.js';
import { ServerConnectionToken, ServerConnectionTokenType } from './serverConnectionToken.js';
import { IServerEnvironmentService } from './serverEnvironmentService.js';

export class RemoteAgentEnvironmentChannel implements IServerChannel {
    private static _namePool = 1;

    constructor(
        private readonly _connectionToken: ServerConnectionToken,
        private readonly _environmentService: IServerEnvironmentService,
        private readonly _userDataProfilesService: IUserDataProfilesService,
        private readonly _extensionHostStatusService: IExtensionHostStatusService,
        private readonly _logService: ILogService
    ) {}

    call<T>(_: unknown, command: string, arg?: unknown): Promise<T>;
    async call(_: unknown, command: string, arg?: unknown): Promise<unknown> {
        switch (command) {
            case 'getEnvironmentData': {
                const args = <IGetEnvironmentDataArguments>arg;
                const uriTransformer = createURITransformer(args.remoteAuthority);

                let environmentData = await this._getEnvironmentData(args.profile);
                environmentData = transformOutgoingURIs(environmentData, uriTransformer);

                return environmentData;
            }

            case 'getExtensionHostExitInfo': {
                const args = <IGetExtensionHostExitInfoArguments>arg;
                return this._extensionHostStatusService.getExitInfo(args.reconnectionToken);
            }

            case 'getDiagnosticInfo': {
                const options = <IDiagnosticInfoOptions>arg;
                const diagnosticInfo: IDiagnosticInfo = { machineInfo: getMachineInfo() };

                const processesPromise: Promise<ProcessItem | void> = options.includeProcesses
                    ? listProcesses(process.pid)
                    : Promise.resolve();

                let workspaceMetadataPromises: Promise<void>[] = [];
                const workspaceMetadata: NonNullable<IDiagnosticInfo['workspaceMetadata']> = {};
                if (options.folders) {
                    // only incoming paths are transformed, so remote authority is unneeded.
                    const uriTransformer = createURITransformer('');
                    const folderPaths = options.folders
                        .map((folder) => URI.revive(uriTransformer.transformIncoming(folder)))
                        .filter((uri) => uri.scheme === 'file');

                    workspaceMetadataPromises = folderPaths.map((folder) => {
                        return collectWorkspaceStats(folder.fsPath, ['node_modules', '.git']).then((stats) => {
                            workspaceMetadata[basename(folder.fsPath)] = stats;
                        });
                    });
                }

                return Promise.all([processesPromise, ...workspaceMetadataPromises]).then(([processes, _]) => {
                    diagnosticInfo.processes = processes || undefined;
                    diagnosticInfo.workspaceMetadata = options.folders ? workspaceMetadata : undefined;
                    return diagnosticInfo;
                });
            }
        }

        throw new Error(`IPC Command ${command} not found`);
    }

    listen(): never {
        throw new Error('Not supported');
    }

    private async _getEnvironmentData(profile?: string): Promise<IRemoteAgentEnvironmentDTO> {
        if (profile && !this._userDataProfilesService.profiles.some((p) => p.id === profile)) {
            await this._userDataProfilesService.createProfile(profile, profile);
        }
        type ProcessWithGlibc = NodeJS.Process & { glibcVersion?: string };
        let isUnsupportedGlibc = false;
        if (process.platform === 'linux') {
            const glibcVersion = (process as ProcessWithGlibc).glibcVersion;
            const minorVersion = glibcVersion ? parseInt(glibcVersion.split('.')[1]) : 28;
            isUnsupportedGlibc = minorVersion <= 27 || !!process.env['VSCODE_SERVER_CUSTOM_GLIBC_LINKER'];
        }
        this._logService.trace(
            `[reconnection-grace-time] Server sending grace time to client: ${this._environmentService.reconnectionGraceTime}ms (${Math.floor(this._environmentService.reconnectionGraceTime / 1000)}s)`
        );
        return {
            pid: process.pid,
            connectionToken:
                this._connectionToken.type !== ServerConnectionTokenType.None ? this._connectionToken.value : '',
            appRoot: URI.file(this._environmentService.appRoot),
            execPath: process.execPath,
            tmpDir: this._environmentService.tmpDir,
            settingsPath: this._environmentService.machineSettingsResource,
            mcpResource: this._environmentService.mcpResource,
            logsPath: this._environmentService.logsHome,
            extensionHostLogsPath: joinPath(
                this._environmentService.logsHome,
                `exthost${RemoteAgentEnvironmentChannel._namePool++}`
            ),
            globalStorageHome: this._userDataProfilesService.defaultProfile.globalStorageHome,
            workspaceStorageHome: this._environmentService.workspaceStorageHome,
            localHistoryHome: this._environmentService.localHistoryHome,
            userHome: this._environmentService.userHome,
            os: platform.OS,
            arch: process.arch,
            marks: performance.getMarks(),
            useHostProxy: !!this._environmentService.args['use-host-proxy'],
            profiles: {
                home: this._userDataProfilesService.profilesHome,
                all: [...this._userDataProfilesService.profiles].map((profile) => ({ ...profile }))
            },
            isUnsupportedGlibc,
            reconnectionGraceTime: this._environmentService.reconnectionGraceTime
        };
    }
}
