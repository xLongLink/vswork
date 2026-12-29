/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isMacintosh, isWindows } from '@vswork/core/common/platform.js';
import * as nls from '@vswork/core/nls.js';
import { localize } from '@vswork/core/nls.js';
import { ipcRenderer } from '@vswork/core/parts/sandbox/electron-browser/globals.js';
import { Action2, MenuId, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    Extensions as ConfigurationExtensions,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '@vswork/platform/contextkey/common/contextkey.js';
import { IDiagnosticInfoOptions, IRemoteDiagnosticInfo } from '@vswork/platform/diagnostics/common/diagnostics.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { PersistentConnectionEventType } from '@vswork/platform/remote/common/remoteAgentConnection.js';
import { IRemoteAuthorityResolverService } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import {
    ITelemetryService,
    TELEMETRY_CRASH_REPORTER_SETTING_ID,
    TELEMETRY_OLD_SETTING_ID,
    TELEMETRY_SETTING_ID
} from '@vswork/platform/telemetry/common/telemetry.js';
import { getTelemetryLevel } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import { IWorkspaceContextService, WorkbenchState } from '@vswork/platform/workspace/common/workspace.js';

import { RemoteNameContext } from '../../../common/contextkeys.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import {
    OpenLocalFileCommand,
    OpenLocalFileFolderCommand,
    OpenLocalFolderCommand,
    RemoteFileDialogContext,
    SaveLocalFileCommand
} from '../../../services/dialogs/browser/simpleFileDialog.js';
import { INativeWorkbenchEnvironmentService } from '../../../services/environment/electron-browser/environmentService.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { ILifecycleService, LifecyclePhase } from '../../../services/lifecycle/common/lifecycle.js';
import {
    IRemoteAgentService,
    remoteConnectionLatencyMeasurer
} from '../../../services/remote/common/remoteAgentService.js';
import {
    IRemoteExplorerService,
    PORT_AUTO_SOURCE_SETTING,
    PORT_AUTO_SOURCE_SETTING_OUTPUT
} from '../../../services/remote/common/remoteExplorerService.js';
import { Tunnel, TunnelCloseReason } from '../../../services/remote/common/tunnelModel.js';

class RemoteAgentDiagnosticListener implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.remoteAgentDiagnosticListener';

    constructor(
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @ILabelService labelService: ILabelService
    ) {
        ipcRenderer.on('vscode:getDiagnosticInfo', (event: unknown, ...args: unknown[]): void => {
            const request = args[0] as { replyChannel: string; args: IDiagnosticInfoOptions };
            const connection = remoteAgentService.getConnection();
            if (connection) {
                const hostName = labelService.getHostLabel(Schemas.vscodeRemote, connection.remoteAuthority);
                remoteAgentService
                    .getDiagnosticInfo(request.args)
                    .then((info) => {
                        if (info) {
                            (info as IRemoteDiagnosticInfo).hostName = hostName;
                            if (remoteConnectionLatencyMeasurer.latency?.high) {
                                (info as IRemoteDiagnosticInfo).latency = {
                                    average: remoteConnectionLatencyMeasurer.latency.average,
                                    current: remoteConnectionLatencyMeasurer.latency.current
                                };
                            }
                        }

                        ipcRenderer.send(request.replyChannel, info);
                    })
                    .catch((e) => {
                        const errorMessage =
                            e instanceof Error && e.message
                                ? `Connection to '${hostName}' could not be established  ${e.message}`
                                : `Connection to '${hostName}' could not be established `;
                        ipcRenderer.send(request.replyChannel, { hostName, errorMessage });
                    });
            } else {
                ipcRenderer.send(request.replyChannel);
            }
        });
    }
}

class RemoteExtensionHostEnvironmentUpdater extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.remoteExtensionHostEnvironmentUpdater';

    constructor(
        @IRemoteAgentService remoteAgentService: IRemoteAgentService,
        @IRemoteAuthorityResolverService
        remoteResolverService: IRemoteAuthorityResolverService,
        @IExtensionService extensionService: IExtensionService
    ) {
        super();

        const connection = remoteAgentService.getConnection();
        if (connection) {
            this._register(
                connection.onDidStateChange(async (e) => {
                    if (e.type === PersistentConnectionEventType.ConnectionGain) {
                        const resolveResult = await remoteResolverService.resolveAuthority(connection.remoteAuthority);
                        if (resolveResult.options && resolveResult.options.extensionHostEnv) {
                            await extensionService.setRemoteEnvironment(resolveResult.options.extensionHostEnv);
                        }
                    }
                })
            );
        }
    }
}

class RemoteTelemetryEnablementUpdater extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.remoteTelemetryEnablementUpdater';

    constructor(
        @IRemoteAgentService
        private readonly remoteAgentService: IRemoteAgentService,
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @ITelemetryService private readonly telemetryService: ITelemetryService
    ) {
        super();

        this.updateRemoteTelemetryEnablement()?.catch(onUnexpectedError);

        this._register(
            configurationService.onDidChangeConfiguration((e) => {
                if (
                    e.affectsConfiguration(TELEMETRY_SETTING_ID) ||
                    e.affectsConfiguration(TELEMETRY_OLD_SETTING_ID) ||
                    e.affectsConfiguration(TELEMETRY_CRASH_REPORTER_SETTING_ID)
                ) {
                    this.updateRemoteTelemetryEnablement()?.catch(onUnexpectedError);
                }
            })
        );
    }

    private updateRemoteTelemetryEnablement(): Promise<void> {
        return this.remoteAgentService.updateTelemetryLevel(
            Math.min(getTelemetryLevel(this.configurationService), this.telemetryService.telemetryLevel)
        );
    }
}

class RemoteEmptyWorkbenchPresentation extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.remoteEmptyWorkbenchPresentation';

    constructor(
        @INativeWorkbenchEnvironmentService
        environmentService: INativeWorkbenchEnvironmentService,
        @IRemoteAuthorityResolverService
        remoteAuthorityResolverService: IRemoteAuthorityResolverService,
        @IConfigurationService configurationService: IConfigurationService,
        @ICommandService commandService: ICommandService,
        @IWorkspaceContextService contextService: IWorkspaceContextService
    ) {
        super();

        function shouldShowExplorer(): boolean {
            const startupEditor = configurationService.getValue<string>('workbench.startupEditor');
            return startupEditor !== 'welcomePage' && startupEditor !== 'welcomePageInEmptyWorkbench';
        }

        function shouldShowTerminal(): boolean {
            return shouldShowExplorer();
        }

        const { remoteAuthority, filesToDiff, filesToMerge, filesToOpenOrCreate, filesToWait } = environmentService;
        if (
            remoteAuthority &&
            contextService.getWorkbenchState() === WorkbenchState.EMPTY &&
            !filesToDiff?.length &&
            !filesToMerge?.length &&
            !filesToOpenOrCreate?.length &&
            !filesToWait
        ) {
            remoteAuthorityResolverService
                .resolveAuthority(remoteAuthority)
                .then(() => {
                    if (shouldShowExplorer()) {
                        commandService.executeCommand('workbench.view.explorer')?.catch(onUnexpectedError);
                    }
                    if (shouldShowTerminal()) {
                        commandService
                            .executeCommand('workbench.action.terminal.toggleTerminal')
                            ?.catch(onUnexpectedError);
                    }
                })
                .catch(onUnexpectedError);
        }
    }
}

/**
 * Sets the 'wslFeatureInstalled' context key if the WSL feature is or was installed on this machine.
 */
class WSLContextKeyInitializer extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.wslContextKeyInitializer';

    constructor(
        @IContextKeyService contextKeyService: IContextKeyService,
        @INativeHostService nativeHostService: INativeHostService,
        @IStorageService storageService: IStorageService,
        @ILifecycleService lifecycleService: ILifecycleService
    ) {
        super();

        const contextKeyId = 'wslFeatureInstalled';
        const storageKey = 'remote.wslFeatureInstalled';

        const defaultValue = storageService.getBoolean(storageKey, StorageScope.APPLICATION, undefined);

        const hasWSLFeatureContext = new RawContextKey<boolean>(
            contextKeyId,
            !!defaultValue,
            nls.localize('wslFeatureInstalled', 'Whether the platform has the WSL feature installed')
        );
        const contextKey = hasWSLFeatureContext.bindTo(contextKeyService);

        if (defaultValue === undefined) {
            lifecycleService
                .when(LifecyclePhase.Eventually)
                .then(() => {
                    nativeHostService
                        .hasWSLFeatureInstalled()
                        .then((res) => {
                            if (res) {
                                contextKey.set(true);
                                // once detected, set to true
                                storageService.store(storageKey, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
                            }
                        })
                        .catch(onUnexpectedError);
                })
                .catch(onUnexpectedError);
        }
    }
}

registerWorkbenchContribution2(
    RemoteAgentDiagnosticListener.ID,
    RemoteAgentDiagnosticListener,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(
    RemoteExtensionHostEnvironmentUpdater.ID,
    RemoteExtensionHostEnvironmentUpdater,
    WorkbenchPhase.Eventually
);
registerWorkbenchContribution2(
    RemoteTelemetryEnablementUpdater.ID,
    RemoteTelemetryEnablementUpdater,
    WorkbenchPhase.BlockRestore
);
registerWorkbenchContribution2(
    RemoteEmptyWorkbenchPresentation.ID,
    RemoteEmptyWorkbenchPresentation,
    WorkbenchPhase.BlockRestore
);
if (isWindows) {
    registerWorkbenchContribution2(WSLContextKeyInitializer.ID, WSLContextKeyInitializer, WorkbenchPhase.BlockRestore);
}

Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
    id: 'remote',
    title: nls.localize('remote', 'Remote'),
    type: 'object',
    properties: {
        'remote.downloadExtensionsLocally': {
            type: 'boolean',
            markdownDescription: nls.localize(
                'remote.downloadExtensionsLocally',
                'When enabled extensions are downloaded locally and installed on remote.'
            ),
            default: false
        }
    }
});

if (isMacintosh) {
    KeybindingsRegistry.registerCommandAndKeybindingRule({
        id: OpenLocalFileFolderCommand.ID,
        weight: KeybindingWeight.WorkbenchContrib,
        primary: KeyMod.CtrlCmd | KeyCode.KeyO,
        when: RemoteFileDialogContext,
        metadata: { description: OpenLocalFileFolderCommand.LABEL, args: [] },
        handler: OpenLocalFileFolderCommand.handler()
    });
} else {
    KeybindingsRegistry.registerCommandAndKeybindingRule({
        id: OpenLocalFileCommand.ID,
        weight: KeybindingWeight.WorkbenchContrib,
        primary: KeyMod.CtrlCmd | KeyCode.KeyO,
        when: RemoteFileDialogContext,
        metadata: { description: OpenLocalFileCommand.LABEL, args: [] },
        handler: OpenLocalFileCommand.handler()
    });
    KeybindingsRegistry.registerCommandAndKeybindingRule({
        id: OpenLocalFolderCommand.ID,
        weight: KeybindingWeight.WorkbenchContrib,
        primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyO),
        when: RemoteFileDialogContext,
        metadata: { description: OpenLocalFolderCommand.LABEL, args: [] },
        handler: OpenLocalFolderCommand.handler()
    });
}

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: SaveLocalFileCommand.ID,
    weight: KeybindingWeight.WorkbenchContrib,
    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyS,
    when: RemoteFileDialogContext,
    metadata: { description: SaveLocalFileCommand.LABEL, args: [] },
    handler: SaveLocalFileCommand.handler()
});

registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: 'workbench.remote.action.closeUnusedPorts',
                title: localize('remote.actions.closeUnusedPorts', 'Close Unused Forwarded Ports'),
                category: localize('remote.category', 'Remote'),
                menu: [{ id: MenuId.CommandPalette }],
                precondition: ContextKeyExpr.and(
                    ContextKeyExpr.notEquals(`config.${PORT_AUTO_SOURCE_SETTING}`, PORT_AUTO_SOURCE_SETTING_OUTPUT),
                    RemoteNameContext
                )
            });
        }

        async run(accessor: ServicesAccessor) {
            const remoteExplorerService = accessor.get(IRemoteExplorerService);
            const ports: Tunnel[] = [];
            // collect all forwarded ports and filter out those who do not have a process running
            const forwarded = remoteExplorerService.tunnelModel.forwarded;
            for (const [_, tunnel] of forwarded) {
                if (tunnel.hasRunningProcess === false) {
                    ports.push(tunnel);
                }
            }

            // Close the collected unused ports
            if (ports.length) {
                for (const port of ports) {
                    await remoteExplorerService.close(
                        { host: port.remoteHost, port: port.remotePort },
                        TunnelCloseReason.User
                    );
                }
            }
        }
    }
);
