/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as os from 'os';

import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { cloneAndChange } from '@vswork/core/common/objects.js';
import * as path from '@vswork/core/common/path.js';
import * as platform from '@vswork/core/common/platform.js';
import { removeDangerousEnvVariables } from '@vswork/core/common/processes.js';
import { isUriComponents, URI } from '@vswork/core/common/uri.js';
import { IURITransformer } from '@vswork/core/common/uriIpc.js';
import { createURITransformer } from '@vswork/core/common/uriTransformer.js';
import { IServerChannel } from '@vswork/core/parts/ipc/common/ipc.js';
import { createRandomIPCHandle } from '@vswork/core/parts/ipc/node/ipc.net.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IExtensionManagementService } from '@vswork/platform/extensionManagement/common/extensionManagement.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { RemoteAgentConnectionContext } from '@vswork/platform/remote/common/remoteAgentEnvironment.js';
import { IEnvironmentVariableCollection } from '@vswork/platform/terminal/common/environmentVariable.js';
import { MergedEnvironmentVariableCollection } from '@vswork/platform/terminal/common/environmentVariableCollection.js';
import {
    deserializeEnvironmentDescriptionMap,
    deserializeEnvironmentVariableCollection
} from '@vswork/platform/terminal/common/environmentVariableShared.js';
import { IPtyHostService, IShellLaunchConfig, ITerminalProfile } from '@vswork/platform/terminal/common/terminal.js';
import { shouldUseEnvironmentVariableCollection } from '@vswork/platform/terminal/common/terminalEnvironment.js';
import {
    IGetTerminalLayoutInfoArgs,
    ISetTerminalLayoutInfoArgs
} from '@vswork/platform/terminal/common/terminalProcess.js';
import { IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';
import { CLIServerBase, ICommandsExecuter } from '@vswork/workbench/api/node/extHostCLIServer.js';
import {
    ICreateTerminalProcessArguments,
    ICreateTerminalProcessResult,
    IWorkspaceFolderData,
    RemoteTerminalChannelEvent,
    RemoteTerminalChannelRequest
} from '@vswork/workbench/contrib/terminal/common/remote/terminal.js';
import * as terminalEnvironment from '@vswork/workbench/contrib/terminal/common/terminalEnvironment.js';
import { AbstractVariableResolverService } from '@vswork/workbench/services/configurationResolver/common/variableResolver.js';

import { buildUserEnvironment } from './extensionHostConnection.js';
import { IServerEnvironmentService } from './serverEnvironmentService.js';

class CustomVariableResolver extends AbstractVariableResolverService {
    constructor(
        env: platform.IProcessEnvironment,
        workspaceFolders: IWorkspaceFolder[],
        activeFileResource: URI | undefined,
        resolvedVariables: { [name: string]: string },
        extensionService: IExtensionManagementService
    ) {
        super(
            {
                getFolderUri: (folderName: string): URI | undefined => {
                    const found = workspaceFolders.filter((f) => f.name === folderName);
                    if (found && found.length > 0) {
                        return found[0].uri;
                    }
                    return undefined;
                },
                getWorkspaceFolderCount: (): number => {
                    return workspaceFolders.length;
                },
                getConfigurationValue: (folderUri: URI, section: string): string | undefined => {
                    return resolvedVariables[`config:${section}`];
                },
                getExecPath: (): string | undefined => {
                    return env.VSCODE_EXEC_PATH;
                },
                getAppRoot: (): string | undefined => {
                    return env.VSCODE_CWD;
                },
                getFilePath: (): string | undefined => {
                    if (activeFileResource) {
                        return path.normalize(activeFileResource.fsPath);
                    }
                    return undefined;
                },
                getSelectedText: (): string | undefined => {
                    return resolvedVariables.selectedText;
                },
                getLineNumber: (): string | undefined => {
                    return resolvedVariables.lineNumber;
                },
                getColumnNumber: (): string | undefined => {
                    return resolvedVariables.columnNumber;
                },
                getExtension: async (id) => {
                    const installed = await extensionService.getInstalled();
                    const found = installed.find((e) => e.identifier.id === id);
                    return found && { extensionLocation: found.location };
                }
            },
            undefined,
            Promise.resolve(os.homedir()),
            Promise.resolve(env)
        );
    }
}

export class RemoteTerminalChannel extends Disposable implements IServerChannel<RemoteAgentConnectionContext> {
    private _lastReqId = 0;
    private readonly _pendingCommands = new Map<
        number,
        { resolve: (value: unknown) => void; reject: (err?: unknown) => void; uriTransformer: IURITransformer }
    >();

    private readonly _onExecuteCommand = this._register(
        new Emitter<{ reqId: number; persistentProcessId: number; commandId: string; commandArgs: unknown[] }>()
    );
    readonly onExecuteCommand = this._onExecuteCommand.event;

    constructor(
        private readonly _environmentService: IServerEnvironmentService,
        private readonly _logService: ILogService,
        private readonly _ptyHostService: IPtyHostService,
        private readonly _productService: IProductService,
        private readonly _extensionManagementService: IExtensionManagementService,
        private readonly _configurationService: IConfigurationService
    ) {
        super();
    }

    call<T>(ctx: RemoteAgentConnectionContext, command: RemoteTerminalChannelRequest, args?: unknown): Promise<T>;
    async call(
        ctx: RemoteAgentConnectionContext,
        command: RemoteTerminalChannelRequest,
        args: unknown = []
    ): Promise<unknown> {
        switch (command) {
            case RemoteTerminalChannelRequest.RestartPtyHost:
                return this._ptyHostService.restartPtyHost();

            case RemoteTerminalChannelRequest.CreateProcess: {
                const uriTransformer = createURITransformer(ctx.remoteAuthority);
                return this._createProcess(uriTransformer, <ICreateTerminalProcessArguments>args);
            }
            case RemoteTerminalChannelRequest.AttachToProcess:
                return this._ptyHostService.attachToProcess(
                    ...(args as Parameters<typeof this._ptyHostService.attachToProcess>)
                );
            case RemoteTerminalChannelRequest.DetachFromProcess:
                return this._ptyHostService.detachFromProcess(
                    ...(args as Parameters<typeof this._ptyHostService.detachFromProcess>)
                );

            case RemoteTerminalChannelRequest.ListProcesses:
                return this._ptyHostService.listProcesses();
            case RemoteTerminalChannelRequest.GetLatency:
                return this._ptyHostService.getLatency();
            case RemoteTerminalChannelRequest.GetPerformanceMarks:
                return this._ptyHostService.getPerformanceMarks();
            case RemoteTerminalChannelRequest.OrphanQuestionReply:
                return this._ptyHostService.orphanQuestionReply(
                    ...(args as Parameters<typeof this._ptyHostService.orphanQuestionReply>)
                );
            case RemoteTerminalChannelRequest.AcceptPtyHostResolvedVariables:
                return this._ptyHostService.acceptPtyHostResolvedVariables(
                    ...(args as Parameters<typeof this._ptyHostService.acceptPtyHostResolvedVariables>)
                );

            case RemoteTerminalChannelRequest.Start:
                return this._ptyHostService.start(...(args as Parameters<typeof this._ptyHostService.start>));
            case RemoteTerminalChannelRequest.Input:
                return this._ptyHostService.input(...(args as Parameters<typeof this._ptyHostService.input>));
            case RemoteTerminalChannelRequest.SendSignal:
                return this._ptyHostService.sendSignal(...(args as Parameters<typeof this._ptyHostService.sendSignal>));
            case RemoteTerminalChannelRequest.AcknowledgeDataEvent:
                return this._ptyHostService.acknowledgeDataEvent(
                    ...(args as Parameters<typeof this._ptyHostService.acknowledgeDataEvent>)
                );
            case RemoteTerminalChannelRequest.Shutdown:
                return this._ptyHostService.shutdown(...(args as Parameters<typeof this._ptyHostService.shutdown>));
            case RemoteTerminalChannelRequest.Resize:
                return this._ptyHostService.resize(...(args as Parameters<typeof this._ptyHostService.resize>));
            case RemoteTerminalChannelRequest.ClearBuffer:
                return this._ptyHostService.clearBuffer(
                    ...(args as Parameters<typeof this._ptyHostService.clearBuffer>)
                );
            case RemoteTerminalChannelRequest.GetInitialCwd:
                return this._ptyHostService.getInitialCwd(
                    ...(args as Parameters<typeof this._ptyHostService.getInitialCwd>)
                );
            case RemoteTerminalChannelRequest.GetCwd:
                return this._ptyHostService.getCwd(...(args as Parameters<typeof this._ptyHostService.getCwd>));

            case RemoteTerminalChannelRequest.ProcessBinary:
                return this._ptyHostService.processBinary(
                    ...(args as Parameters<typeof this._ptyHostService.processBinary>)
                );

            case RemoteTerminalChannelRequest.SendCommandResult:
                return this._sendCommandResult(...(args as Parameters<typeof this._sendCommandResult>));
            case RemoteTerminalChannelRequest.InstallAutoReply:
                return this._ptyHostService.installAutoReply(
                    ...(args as Parameters<typeof this._ptyHostService.installAutoReply>)
                );
            case RemoteTerminalChannelRequest.UninstallAllAutoReplies:
                return this._ptyHostService.uninstallAllAutoReplies(
                    ...(args as Parameters<typeof this._ptyHostService.uninstallAllAutoReplies>)
                );
            case RemoteTerminalChannelRequest.GetDefaultSystemShell:
                return this._getDefaultSystemShell(...(args as Parameters<typeof this._getDefaultSystemShell>));
            case RemoteTerminalChannelRequest.GetProfiles:
                return this._getProfiles(...(args as Parameters<typeof this._getProfiles>));
            case RemoteTerminalChannelRequest.GetEnvironment:
                return this._getEnvironment();
            case RemoteTerminalChannelRequest.GetWslPath:
                return this._getWslPath(...(args as Parameters<typeof this._getWslPath>));
            case RemoteTerminalChannelRequest.GetTerminalLayoutInfo:
                return this._ptyHostService.getTerminalLayoutInfo(<IGetTerminalLayoutInfoArgs>args);
            case RemoteTerminalChannelRequest.SetTerminalLayoutInfo:
                return this._ptyHostService.setTerminalLayoutInfo(<ISetTerminalLayoutInfoArgs>args);
            case RemoteTerminalChannelRequest.SerializeTerminalState:
                return this._ptyHostService.serializeTerminalState(
                    ...(args as Parameters<typeof this._ptyHostService.serializeTerminalState>)
                );
            case RemoteTerminalChannelRequest.ReviveTerminalProcesses:
                return this._ptyHostService.reviveTerminalProcesses(
                    ...(args as Parameters<typeof this._ptyHostService.reviveTerminalProcesses>)
                );
            case RemoteTerminalChannelRequest.GetRevivedPtyNewId:
                return this._ptyHostService.getRevivedPtyNewId(
                    ...(args as Parameters<typeof this._ptyHostService.getRevivedPtyNewId>)
                );
            case RemoteTerminalChannelRequest.SetUnicodeVersion:
                return this._ptyHostService.setUnicodeVersion(
                    ...(args as Parameters<typeof this._ptyHostService.setUnicodeVersion>)
                );
            case RemoteTerminalChannelRequest.SetNextCommandId:
                return this._ptyHostService.setNextCommandId(
                    ...(args as Parameters<typeof this._ptyHostService.setNextCommandId>)
                );
            case RemoteTerminalChannelRequest.ReduceConnectionGraceTime:
                return this._reduceConnectionGraceTime();
            case RemoteTerminalChannelRequest.UpdateIcon:
                return this._ptyHostService.updateIcon(...(args as Parameters<typeof this._ptyHostService.updateIcon>));
            case RemoteTerminalChannelRequest.UpdateTitle:
                return this._ptyHostService.updateTitle(
                    ...(args as Parameters<typeof this._ptyHostService.updateTitle>)
                );
            case RemoteTerminalChannelRequest.UpdateProperty:
                return this._ptyHostService.updateProperty(
                    ...(args as Parameters<typeof this._ptyHostService.updateProperty>)
                );
            case RemoteTerminalChannelRequest.RefreshProperty:
                return this._ptyHostService.refreshProperty(
                    ...(args as Parameters<typeof this._ptyHostService.refreshProperty>)
                );
            case RemoteTerminalChannelRequest.RequestDetachInstance:
                return this._ptyHostService.requestDetachInstance(
                    ...(args as Parameters<typeof this._ptyHostService.requestDetachInstance>)
                );
            case RemoteTerminalChannelRequest.FreePortKillProcess:
                return this._ptyHostService.freePortKillProcess(
                    ...(args as Parameters<typeof this._ptyHostService.freePortKillProcess>)
                );
            case RemoteTerminalChannelRequest.AcceptDetachedInstance:
            case RemoteTerminalChannelRequest.AcceptDetachInstanceReply:
                return this._ptyHostService.acceptDetachInstanceReply(
                    ...(args as Parameters<typeof this._ptyHostService.acceptDetachInstanceReply>)
                );
            default:
                throw new Error(`IPC Command ${String(command satisfies never)} not found`);
        }
    }

    listen<T>(_: unknown, event: RemoteTerminalChannelEvent, _arg: unknown): Event<T> {
        switch (event) {
            case RemoteTerminalChannelEvent.OnPtyHostExitEvent:
                return (this._ptyHostService.onPtyHostExit || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnPtyHostStartEvent:
                return (this._ptyHostService.onPtyHostStart || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnPtyHostUnresponsiveEvent:
                return (this._ptyHostService.onPtyHostUnresponsive || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnPtyHostResponsiveEvent:
                return (this._ptyHostService.onPtyHostResponsive || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnPtyHostRequestResolveVariablesEvent:
                return (this._ptyHostService.onPtyHostRequestResolveVariables || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnProcessDataEvent:
                return this._ptyHostService.onProcessData as Event<T>;
            case RemoteTerminalChannelEvent.OnProcessReadyEvent:
                return this._ptyHostService.onProcessReady as Event<T>;
            case RemoteTerminalChannelEvent.OnProcessExitEvent:
                return this._ptyHostService.onProcessExit as Event<T>;
            case RemoteTerminalChannelEvent.OnProcessReplayEvent:
                return this._ptyHostService.onProcessReplay as Event<T>;
            case RemoteTerminalChannelEvent.OnProcessOrphanQuestion:
                return this._ptyHostService.onProcessOrphanQuestion as Event<T>;
            case RemoteTerminalChannelEvent.OnExecuteCommand:
                return this.onExecuteCommand as Event<T>;
            case RemoteTerminalChannelEvent.OnDidRequestDetach:
                return (this._ptyHostService.onDidRequestDetach || Event.None) as Event<T>;
            case RemoteTerminalChannelEvent.OnDidChangeProperty:
                return this._ptyHostService.onDidChangeProperty as Event<T>;
            default:
                throw new Error(`IPC Command ${String(event satisfies never)} not found`);
        }
    }

    private async _createProcess(
        uriTransformer: IURITransformer,
        args: ICreateTerminalProcessArguments
    ): Promise<ICreateTerminalProcessResult> {
        const shellLaunchConfig: IShellLaunchConfig = {
            name: args.shellLaunchConfig.name,
            executable: args.shellLaunchConfig.executable,
            args: args.shellLaunchConfig.args,
            cwd:
                typeof args.shellLaunchConfig.cwd === 'string' || typeof args.shellLaunchConfig.cwd === 'undefined'
                    ? args.shellLaunchConfig.cwd
                    : URI.revive(uriTransformer.transformIncoming(args.shellLaunchConfig.cwd)),
            env: args.shellLaunchConfig.env,
            useShellEnvironment: args.shellLaunchConfig.useShellEnvironment,
            reconnectionProperties: args.shellLaunchConfig.reconnectionProperties,
            type: args.shellLaunchConfig.type,
            isFeatureTerminal: args.shellLaunchConfig.isFeatureTerminal,
            forceShellIntegration: args.shellLaunchConfig.forceShellIntegration,
            tabActions: args.shellLaunchConfig.tabActions,
            shellIntegrationEnvironmentReporting: args.shellLaunchConfig.shellIntegrationEnvironmentReporting
        };

        const resolverEnv = { ...args.resolverEnv };
        // Only keys are inspected, `null` values are kept so they can unset inherited variables
        removeDangerousEnvVariables(resolverEnv as platform.IProcessEnvironment);
        const baseEnv = await buildUserEnvironment(
            resolverEnv,
            !!args.shellLaunchConfig.useShellEnvironment,
            platform.language,
            this._environmentService,
            this._logService,
            this._configurationService
        );
        this._logService.trace('baseEnv', baseEnv);

        const reviveWorkspaceFolder = (workspaceData: IWorkspaceFolderData): IWorkspaceFolder => {
            return {
                uri: URI.revive(uriTransformer.transformIncoming(workspaceData.uri)),
                name: workspaceData.name,
                index: workspaceData.index,
                toResource: () => {
                    throw new Error('Not implemented');
                }
            };
        };
        const workspaceFolders = args.workspaceFolders.map(reviveWorkspaceFolder);
        const activeWorkspaceFolder = args.activeWorkspaceFolder
            ? reviveWorkspaceFolder(args.activeWorkspaceFolder)
            : undefined;
        const activeFileResource = args.activeFileResource
            ? URI.revive(uriTransformer.transformIncoming(args.activeFileResource))
            : undefined;
        const customVariableResolver = new CustomVariableResolver(
            baseEnv,
            workspaceFolders,
            activeFileResource,
            args.resolvedVariables,
            this._extensionManagementService
        );
        const variableResolver = terminalEnvironment.createVariableResolver(
            activeWorkspaceFolder,
            baseEnv,
            customVariableResolver
        );

        // Get the initial cwd
        const initialCwd = await terminalEnvironment.getCwd(
            shellLaunchConfig,
            os.homedir(),
            variableResolver,
            activeWorkspaceFolder?.uri,
            args.configuration['terminal.integrated.cwd'],
            this._logService
        );
        shellLaunchConfig.cwd = initialCwd;

        const envPlatformKey = platform.isWindows
            ? 'terminal.integrated.env.windows'
            : platform.isMacintosh
              ? 'terminal.integrated.env.osx'
              : 'terminal.integrated.env.linux';
        const envFromConfig = args.configuration[envPlatformKey];
        const env = await terminalEnvironment.createTerminalEnvironment(
            shellLaunchConfig,
            envFromConfig,
            variableResolver,
            this._productService.version,
            args.configuration['terminal.integrated.detectLocale'],
            baseEnv
        );

        // Apply extension environment variable collections to the environment
        if (shouldUseEnvironmentVariableCollection(shellLaunchConfig)) {
            const entries: [string, IEnvironmentVariableCollection][] = [];
            for (const [k, v, d] of args.envVariableCollections) {
                entries.push([
                    k,
                    {
                        map: deserializeEnvironmentVariableCollection(v),
                        descriptionMap: deserializeEnvironmentDescriptionMap(d)
                    }
                ]);
            }
            const envVariableCollections = new Map<string, IEnvironmentVariableCollection>(entries);
            const mergedCollection = new MergedEnvironmentVariableCollection(envVariableCollections);
            const workspaceFolder = activeWorkspaceFolder ? (activeWorkspaceFolder ?? undefined) : undefined;
            await mergedCollection.applyToProcessEnvironment(env, { workspaceFolder }, variableResolver);
        }

        // Fork the process and listen for messages
        this._logService.debug(`Terminal process launching on remote agent`, {
            shellLaunchConfig,
            initialCwd,
            cols: args.cols,
            rows: args.rows,
            env
        });

        // Setup the CLI server to support forwarding commands run from the CLI
        const ipcHandlePath = createRandomIPCHandle();
        env.VSCODE_IPC_HOOK_CLI = ipcHandlePath;

        const persistentProcessId = await this._ptyHostService.createProcess(
            shellLaunchConfig,
            initialCwd,
            args.cols,
            args.rows,
            args.unicodeVersion,
            env,
            baseEnv,
            args.options,
            args.shouldPersistTerminal,
            args.workspaceId,
            args.workspaceName
        );
        const commandsExecuter: ICommandsExecuter = {
            executeCommand: <T>(id: string, ...args: unknown[]): Promise<T> =>
                this._executeCommand(persistentProcessId, id, args, uriTransformer)
        };
        const cliServer = new CLIServerBase(commandsExecuter, this._logService, ipcHandlePath);
        this._ptyHostService.onProcessExit((e) => e.id === persistentProcessId && cliServer.dispose());

        return { persistentTerminalId: persistentProcessId, resolvedShellLaunchConfig: shellLaunchConfig };
    }

    private _executeCommand<T>(
        persistentProcessId: number,
        commandId: string,
        commandArgs: unknown[],
        uriTransformer: IURITransformer
    ): Promise<T> {
        const { resolve, reject, promise } = Promise.withResolvers<T>();

        const reqId = ++this._lastReqId;
        this._pendingCommands.set(reqId, { resolve: resolve as (value: unknown) => void, reject, uriTransformer });

        const serializedCommandArgs = cloneAndChange(commandArgs, (obj: unknown) => {
            if (isUriComponents(obj) && '$mid' in obj && obj.$mid === 1) {
                return uriTransformer.transformOutgoing(obj);
            }
            if (obj && obj instanceof URI) {
                return uriTransformer.transformOutgoingURI(obj);
            }
            return undefined;
        }) as unknown[];
        this._onExecuteCommand.fire({ reqId, persistentProcessId, commandId, commandArgs: serializedCommandArgs });

        return promise;
    }

    private _sendCommandResult(reqId: number, isError: boolean, serializedPayload: unknown): void {
        const data = this._pendingCommands.get(reqId);
        if (!data) {
            return;
        }
        this._pendingCommands.delete(reqId);
        const payload: unknown = cloneAndChange(serializedPayload, (obj: unknown) => {
            if (isUriComponents(obj) && '$mid' in obj && obj.$mid === 1) {
                return data.uriTransformer.transformIncoming(obj);
            }
            return undefined;
        });
        if (isError) {
            data.reject(payload);
        } else {
            data.resolve(payload);
        }
    }

    private _getDefaultSystemShell(osOverride?: platform.OperatingSystem): Promise<string> {
        return this._ptyHostService.getDefaultSystemShell(osOverride);
    }

    private async _getProfiles(
        workspaceId: string,
        profiles: unknown,
        defaultProfile: unknown,
        includeDetectedProfiles?: boolean
    ): Promise<ITerminalProfile[]> {
        return (
            (await this._ptyHostService.getProfiles(workspaceId, profiles, defaultProfile, includeDetectedProfiles)) ??
            []
        );
    }

    private _getEnvironment(): platform.IProcessEnvironment {
        return { ...process.env };
    }

    private _getWslPath(original: string, direction: 'unix-to-win' | 'win-to-unix'): Promise<string> {
        return this._ptyHostService.getWslPath(original, direction);
    }

    private _reduceConnectionGraceTime(): Promise<void> {
        return this._ptyHostService.reduceConnectionGraceTime();
    }
}
