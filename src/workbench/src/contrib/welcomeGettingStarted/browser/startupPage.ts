/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getActiveElement } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import * as arrays from '@vswork/core/common/arrays.js';
import { asPromise } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { joinPath } from '@vswork/core/common/resources.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { INotificationService } from '@vswork/platform/notification/common/notification.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';
import { TelemetryLevel } from '@vswork/platform/telemetry/common/telemetry.js';
import { getTelemetryLevel } from '@vswork/platform/telemetry/common/telemetryUtils.js';
import {
    IWorkspaceContextService,
    UNKNOWN_EMPTY_WINDOW_WORKSPACE,
    WorkbenchState
} from '@vswork/platform/workspace/common/workspace.js';

import { AuxiliaryBarMaximizedContext } from '../../../common/contextkeys.js';
import { IWorkbenchContribution } from '../../../common/contributions.js';
import { IAgentsModeService } from '../../../services/agentsMode/common/agentsMode.js';
import {
    IEditorResolverService,
    RegisteredEditorPriority
} from '../../../services/editor/common/editorResolverService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IWorkbenchEnvironmentService } from '../../../services/environment/common/environmentService.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { ILifecycleService, LifecyclePhase, StartupKind } from '../../../services/lifecycle/common/lifecycle.js';
import { TerminalCommandId } from '../../terminal/common/terminal.js';
import { GettingStartedEditorOptions, GettingStartedInput, gettingStartedInputTypeId } from './gettingStartedInput.js';

export const restoreWalkthroughsConfigurationKey = 'workbench.welcomePage.restorableWalkthroughs';
export type RestoreWalkthroughsConfigurationValue = { folder: string; category?: string; step?: string };

const configurationKey = 'workbench.startupEditor';
const oldConfigurationKey = 'workbench.welcome.enabled';
const telemetryOptOutStorageKey = 'workbench.telemetryOptOutShown';

export class StartupPageEditorResolverContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.startupPageEditorResolver';

    constructor(
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IEditorResolverService editorResolverService: IEditorResolverService
    ) {
        super();

        this._register(
            editorResolverService.registerEditor(
                `${GettingStartedInput.RESOURCE.scheme}:/**`,
                {
                    id: GettingStartedInput.ID,
                    label: localize('welcome.displayName', 'Welcome Page'),
                    priority: RegisteredEditorPriority.builtin
                },
                {
                    singlePerResource: true,
                    canSupportResource: (uri) => uri.scheme === GettingStartedInput.RESOURCE.scheme
                },
                {
                    createEditorInput: ({ options }) => {
                        return {
                            editor: this.instantiationService.createInstance(
                                GettingStartedInput,
                                options as GettingStartedEditorOptions
                            ),
                            options: { ...options, pinned: false }
                        };
                    }
                }
            )
        );
    }
}

export class StartupPageRunnerContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.startupPageRunner';
    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IEditorService private readonly editorService: IEditorService,
        @IFileService private readonly fileService: IFileService,
        @IWorkspaceContextService
        private readonly contextService: IWorkspaceContextService,
        @ILifecycleService private readonly lifecycleService: ILifecycleService,
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService,
        @IProductService private readonly productService: IProductService,
        @ICommandService private readonly commandService: ICommandService,
        @IWorkbenchEnvironmentService
        private readonly environmentService: IWorkbenchEnvironmentService,
        @IStorageService private readonly storageService: IStorageService,
        @INotificationService
        private readonly notificationService: INotificationService,
        @IContextKeyService private readonly contextKeyService: IContextKeyService,
        @IAgentsModeService private readonly agentsModeService: IAgentsModeService
    ) {
        super();

        this.run().then(undefined, onUnexpectedError);
        this._register(
            this.editorService.onDidCloseEditor((e) => {
                if (e.editor instanceof GettingStartedInput) {
                    e.editor.selectedCategory = undefined;
                    e.editor.selectedStep = undefined;
                }
            })
        );
    }

    private async run() {
        // Wait for resolving startup editor until we are restored to reduce startup pressure
        await this.lifecycleService.when(LifecyclePhase.Restored);

        // Agents mode shows no startup editor; it closes the Welcome pages the window restored in the mode itself
        if (this.agentsModeService.isActive) {
            return;
        }

        if (AuxiliaryBarMaximizedContext.getValue(this.contextKeyService)) {
            // If the auxiliary bar is maximized, we do not show the welcome page.
            return;
        }

        // Always open Welcome page for first-launch, no matter what is open or which startupEditor is set.
        if (
            this.productService.enableTelemetry &&
            this.productService.showTelemetryOptOut &&
            getTelemetryLevel(this.configurationService) !== TelemetryLevel.NONE &&
            !this.environmentService.skipWelcome &&
            !this.storageService.get(telemetryOptOutStorageKey, StorageScope.PROFILE)
        ) {
            this.storageService.store(telemetryOptOutStorageKey, true, StorageScope.PROFILE, StorageTarget.USER);
        }

        if (this.tryOpenWalkthroughForFolder()) {
            return;
        }

        const enabled = isStartupPageEnabled(this.configurationService, this.contextService, this.environmentService);
        if (enabled && this.lifecycleService.startupKind !== StartupKind.ReloadedWindow) {
            // Open the welcome even if we opened a set of default editors
            if (!this.editorService.activeEditor || this.layoutService.openedDefaultEditors) {
                const startupEditorSetting = this.configurationService.inspect<string>(configurationKey);

                if (startupEditorSetting.value === 'readme') {
                    await this.openReadme();
                } else if (
                    startupEditorSetting.value === 'welcomePage' ||
                    startupEditorSetting.value === 'welcomePageInEmptyWorkbench'
                ) {
                    await this.openGettingStarted(true);
                } else if (startupEditorSetting.value === 'terminal') {
                    this.commandService
                        .executeCommand(TerminalCommandId.CreateTerminalEditor)
                        ?.catch(onUnexpectedError);
                }
            }
        }
    }

    private tryOpenWalkthroughForFolder(): boolean {
        const toRestore = this.storageService.get(restoreWalkthroughsConfigurationKey, StorageScope.PROFILE);
        if (!toRestore) {
            return false;
        } else {
            const restoreData = JSON.parse(toRestore) as RestoreWalkthroughsConfigurationValue;
            const currentWorkspace = this.contextService.getWorkspace();
            if (
                restoreData.folder === UNKNOWN_EMPTY_WINDOW_WORKSPACE.id ||
                restoreData.folder === currentWorkspace.folders[0].uri.toString()
            ) {
                const options: GettingStartedEditorOptions = {
                    selectedCategory: restoreData.category,
                    selectedStep: restoreData.step,
                    pinned: false,
                    preserveFocus: this.shouldPreserveFocus()
                };
                this.editorService
                    .openEditor({ resource: GettingStartedInput.RESOURCE, options })
                    ?.catch(onUnexpectedError);
                this.storageService.remove(restoreWalkthroughsConfigurationKey, StorageScope.PROFILE);
                return true;
            }
        }
        return false;
    }

    private async openReadme() {
        const readmes = arrays.coalesce(
            await Promise.all(
                this.contextService.getWorkspace().folders.map(async (folder) => {
                    const folderUri = folder.uri;
                    const folderStat = await this.fileService.resolve(folderUri).catch(onUnexpectedError);
                    const files = folderStat?.children ? folderStat.children.map((child) => child.name).sort() : [];
                    const file =
                        files.find((file) => file.toLowerCase() === 'readme.md') ||
                        files.find((file) => file.toLowerCase().startsWith('readme'));
                    if (file) {
                        return joinPath(folderUri, file);
                    } else {
                        return undefined;
                    }
                })
            )
        );

        if (!this.editorService.activeEditor) {
            if (readmes.length) {
                const isMarkDown = (readme: URI) => readme.path.toLowerCase().endsWith('.md');
                await Promise.all([
                    this.commandService
                        .executeCommand('markdown.showPreview', null, readmes.filter(isMarkDown), { locked: true })
                        .catch((error) => {
                            this.notificationService.error(
                                localize(
                                    'startupPage.markdownPreviewError',
                                    'Could not open markdown preview: {0}.\n\nPlease make sure the markdown extension is enabled.',
                                    error instanceof Error ? error.message : String(error)
                                )
                            );
                        }),
                    this.editorService.openEditors(
                        readmes
                            .filter((readme) => !isMarkDown(readme))
                            .map((readme) => ({
                                resource: readme,
                                options: { preserveFocus: this.shouldPreserveFocus() }
                            }))
                    )
                ]);
            } else {
                // If no readme is found, default to showing the welcome page.
                await this.openGettingStarted();
            }
        }
    }

    private openGettingStarted(showTelemetryNotice?: boolean) {
        return asPromise(() => {
            const startupEditorTypeID = gettingStartedInputTypeId;
            const editor = this.editorService.activeEditor;

            // Ensure that the welcome editor won't get opened more than once
            if (
                editor?.typeId === startupEditorTypeID ||
                this.editorService.editors.some((e) => e.typeId === startupEditorTypeID)
            ) {
                return;
            }

            if (startupEditorTypeID === gettingStartedInputTypeId) {
                this.editorService
                    .openEditor({
                        resource: GettingStartedInput.RESOURCE,
                        options: {
                            index: editor ? 0 : undefined,
                            pinned: false,
                            preserveFocus: this.shouldPreserveFocus(),
                            ...{ showTelemetryNotice }
                        }
                    })
                    ?.catch(onUnexpectedError);
            }
        });
    }

    private shouldPreserveFocus(): boolean {
        const activeElement = getActiveElement();
        if (
            !activeElement ||
            activeElement === mainWindow.document.body ||
            this.layoutService.hasFocus(Parts.EDITOR_PART)
        ) {
            return false; // steal focus if nothing meaningful is focused or editor area has focus
        }

        return true; // do not steal focus
    }
}

function isStartupPageEnabled(
    configurationService: IConfigurationService,
    contextService: IWorkspaceContextService,
    environmentService: IWorkbenchEnvironmentService
) {
    if (environmentService.skipWelcome) {
        return false;
    }

    const startupEditor = configurationService.inspect<string>(configurationKey);
    if (!startupEditor.userValue && !startupEditor.workspaceValue) {
        const welcomeEnabled = configurationService.inspect(oldConfigurationKey);
        if (welcomeEnabled.value !== undefined && welcomeEnabled.value !== null) {
            return welcomeEnabled.value;
        }
    }

    return (
        startupEditor.value === 'welcomePage' ||
        startupEditor.value === 'readme' ||
        (contextService.getWorkbenchState() === WorkbenchState.EMPTY &&
            startupEditor.value === 'welcomePageInEmptyWorkbench') ||
        startupEditor.value === 'terminal'
    );
}
