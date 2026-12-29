/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import * as paths from '@vswork/core/common/path.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import {
    ConfigurationScope,
    Extensions,
    type IConfigurationPropertySchema,
    IConfigurationRegistry
} from '@vswork/platform/configuration/common/configurationRegistry.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { IExternalTerminalSettings } from '@vswork/platform/externalTerminal/common/externalTerminal.js';
import { IExternalTerminalService } from '@vswork/platform/externalTerminal/electron-browser/externalTerminalService.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IQuickInputService, IQuickPickItem } from '@vswork/platform/quickinput/common/quickInput.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { IRemoteAuthorityResolverService } from '@vswork/platform/remote/common/remoteAuthorityResolver.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { IsSessionsWindowContext } from '../../../common/contextkeys.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../common/contributions.js';
import { IHistoryService } from '../../../services/history/common/history.js';
import { TerminalContextKeys } from '../../terminal/common/terminalContextKey.js';

const OPEN_NATIVE_CONSOLE_COMMAND_ID = 'workbench.action.terminal.openNativeConsole';
KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: OPEN_NATIVE_CONSOLE_COMMAND_ID,
    primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyC,
    when: ContextKeyExpr.and(TerminalContextKeys.notFocus, IsSessionsWindowContext.negate()),
    weight: KeybindingWeight.WorkbenchContrib,
    handler: async (accessor) => {
        const historyService = accessor.get(IHistoryService);
        // Open external terminal in local workspaces
        const terminalService = accessor.get(IExternalTerminalService);
        const configurationService = accessor.get(IConfigurationService);
        const remoteAuthorityResolverService = accessor.get(IRemoteAuthorityResolverService);
        const workspaceContextService = accessor.get(IWorkspaceContextService);
        const quickInputService = accessor.get(IQuickInputService);
        const labelService = accessor.get(ILabelService);
        const config = configurationService.getValue<IExternalTerminalSettings>('terminal.external');

        // When there are multiple workspace folders, let the user pick one
        const folders = workspaceContextService.getWorkspace().folders;
        let root: URI | undefined;
        if (folders.length > 1) {
            const folderPicks: IQuickPickItem[] = folders.map((folder) => ({
                label: folder.name,
                description: labelService.getUriLabel(folder.uri, { relative: true })
            }));
            const pick = await quickInputService.pick(folderPicks, {
                placeHolder: nls.localize('selectWorkspace', 'Select workspace folder')
            });
            if (!pick) {
                return;
            }
            root = folders[folderPicks.indexOf(pick)].uri;
        } else {
            root = historyService.getLastActiveWorkspaceRoot();
        }

        // It's a local workspace, open the root
        if (root?.scheme === Schemas.file) {
            terminalService.openTerminal(config, root.fsPath)?.catch(onUnexpectedError);
            return;
        }

        // If it's a remote workspace, open the canonical URI if it is a local folder
        try {
            if (root?.scheme === Schemas.vscodeRemote) {
                const canonicalUri = await remoteAuthorityResolverService.getCanonicalURI(root);
                if (canonicalUri.scheme === Schemas.file) {
                    terminalService.openTerminal(config, canonicalUri.fsPath)?.catch(onUnexpectedError);
                    return;
                }
            }
        } catch {
            /* External terminals may be unavailable. */
        }

        // Open the current file's folder if it's local or its canonical URI is local
        // Opens current file's folder, if no folder is open in editor
        const activeFile = historyService.getLastActiveFile(Schemas.file);
        if (activeFile?.scheme === Schemas.file) {
            terminalService.openTerminal(config, paths.dirname(activeFile.fsPath))?.catch(onUnexpectedError);
            return;
        }
        try {
            if (activeFile?.scheme === Schemas.vscodeRemote) {
                const canonicalUri = await remoteAuthorityResolverService.getCanonicalURI(activeFile);
                if (canonicalUri.scheme === Schemas.file) {
                    terminalService.openTerminal(config, canonicalUri.fsPath)?.catch(onUnexpectedError);
                    return;
                }
            }
        } catch {
            /* External terminals may be unavailable. */
        }

        // Fallback to opening without a cwd which will end up using the local home path
        terminalService.openTerminal(config, undefined)?.catch(onUnexpectedError);
    }
});

MenuRegistry.appendMenuItem(MenuId.CommandPalette, {
    command: {
        id: OPEN_NATIVE_CONSOLE_COMMAND_ID,
        title: nls.localize2('globalConsoleAction', 'Open New External Terminal')
    }
});

export class ExternalTerminalContribution implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.externalTerminal.nativeConfiguration';

    public _serviceBrand: undefined;
    constructor(
        @IExternalTerminalService
        private readonly _externalTerminalService: IExternalTerminalService
    ) {
        this._updateConfiguration()?.catch(onUnexpectedError);
    }

    private async _updateConfiguration(): Promise<void> {
        const terminals = await this._externalTerminalService.getDefaultTerminalForPlatforms();
        const configurationRegistry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
        const terminalKindProperties: Partial<IConfigurationPropertySchema> = {
            type: 'string',
            enum: ['integrated', 'external', 'both'],
            enumDescriptions: [
                nls.localize('terminal.kind.integrated', 'Show the integrated terminal action.'),
                nls.localize('terminal.kind.external', 'Show the external terminal action.'),
                nls.localize('terminal.kind.both', 'Show both integrated and external terminal actions.')
            ],
            default: 'integrated'
        };
        configurationRegistry.registerConfiguration({
            id: 'externalTerminal',
            order: 100,
            title: nls.localize('terminalConfigurationTitle', 'External Terminal'),
            type: 'object',
            properties: {
                'terminal.explorerKind': {
                    ...terminalKindProperties,
                    description: nls.localize(
                        'explorer.openInTerminalKind',
                        'When opening a file from the Explorer in a terminal, determines what kind of terminal will be launched'
                    )
                },
                'terminal.sourceControlRepositoriesKind': {
                    ...terminalKindProperties,
                    description: nls.localize(
                        'sourceControlRepositories.openInTerminalKind',
                        'When opening a repository from the Source Control Repositories view in a terminal, determines what kind of terminal will be launched'
                    )
                },
                'terminal.external.windowsExec': {
                    type: 'string',
                    description: nls.localize(
                        'terminal.external.windowsExec',
                        'Customizes which terminal to run on Windows.'
                    ),
                    default: terminals.windows,
                    scope: ConfigurationScope.APPLICATION
                },
                'terminal.external.osxExec': {
                    type: 'string',
                    description: nls.localize(
                        'terminal.external.osxExec',
                        'Customizes which terminal application to run on macOS.'
                    ),
                    default: terminals.osx,
                    scope: ConfigurationScope.APPLICATION
                },
                'terminal.external.linuxExec': {
                    type: 'string',
                    description: nls.localize(
                        'terminal.external.linuxExec',
                        'Customizes which terminal to run on Linux.'
                    ),
                    default: terminals.linux,
                    scope: ConfigurationScope.APPLICATION
                }
            }
        });
    }
}

// Register workbench contributions
registerWorkbenchContribution2(
    ExternalTerminalContribution.ID,
    ExternalTerminalContribution,
    WorkbenchPhase.AfterRestored
);
