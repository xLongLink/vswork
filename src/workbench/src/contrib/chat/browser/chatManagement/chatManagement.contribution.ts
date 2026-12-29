/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ModelRouterEnabledSettingId } from '@vswork/agents/common/modelRouterConfig.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode } from '@vswork/core/common/keyCodes.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '@vswork/platform/extensions/common/extensions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { IInstantiationService, ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IProductService } from '@vswork/platform/product/common/productService.js';
import { IProgressService, ProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';

import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../../browser/editor.js';
import { ResourceContextKey } from '../../../../common/contextkeys.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '../../../../common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry, IEditorSerializer } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import {
    ChatEntitlementContextKeys,
    IChatEntitlementService
} from '../../../../services/chat/common/chatEntitlementService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import {
    EnablementState,
    IWorkbenchExtensionEnablementService
} from '../../../../services/extensionManagement/common/extensionManagement.js';
import { IExtensionsWorkbenchService } from '../../../extensions/common/extensions.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { SessionType } from '../../common/chatSessionsService.js';
import {
    CONTEXT_MODELS_EDITOR,
    CONTEXT_MODELS_SEARCH_FOCUS,
    MANAGE_CHAT_COMMAND_ID,
    MODEL_ROUTERS_EDITOR_ID
} from '../../common/constants.js';
import { ICustomizationHarnessService } from '../../common/customizationHarnessService.js';
import { ILanguageModelsConfigurationService } from '../../common/languageModelsConfiguration.js';
import { CHAT_CATEGORY } from '../actions/chatActions.js';
import { IChatWidgetService } from '../chat.js';
import { ModelsManagementEditor } from './chatManagementEditor.js';
import { ModelsManagementEditorInput } from './chatManagementEditorInput.js';
import { registerModelRouterDecisionCommands } from './modelRouterDecisionActions.js';
import {
    hasModelRoutersEditor,
    IModelRoutersEditorOptions,
    ModelRoutersEditorInput
} from './modelRoutersEditorInput.js';

const languageModelsOpenSettingsIcon = registerIcon(
    'language-models-open-settings',
    Codicon.goToFile,
    localize('languageModelsOpenSettings', 'Icon for open language models settings commands.')
);

const LANGUAGE_MODELS_ENTITLEMENT_PRECONDITION = ContextKeyExpr.and(
    ChatContextKeys.enabled,
    ContextKeyExpr.or(
        ChatContextKeys.Entitlement.planFree,
        ChatContextKeys.Entitlement.planEdu,
        ChatContextKeys.Entitlement.planPro,
        ChatContextKeys.Entitlement.planProPlus,
        ChatContextKeys.Entitlement.planMax,
        ChatContextKeys.Entitlement.planBusiness,
        ChatContextKeys.Entitlement.planEnterprise,
        ChatContextKeys.Entitlement.internal,
        ChatEntitlementContextKeys.clientByokEnabled
    )
);

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
    EditorPaneDescriptor.create(
        ModelsManagementEditor,
        ModelsManagementEditor.ID,
        localize('modelsManagementEditor', 'Models Management Editor')
    ),
    [new SyncDescriptor(ModelsManagementEditorInput)]
);

class ModelsManagementEditorInputSerializer implements IEditorSerializer {
    canSerialize(_editorInput: EditorInput): boolean {
        return true;
    }

    serialize(_input: ModelsManagementEditorInput): string {
        return '';
    }

    deserialize(instantiationService: IInstantiationService): ModelsManagementEditorInput {
        return instantiationService.createInstance(ModelsManagementEditorInput);
    }
}

Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
    ModelsManagementEditorInput.ID,
    ModelsManagementEditorInputSerializer
);

/**
 * Enable + activate the Copilot Chat extension if installed but disabled.
 */
async function ensureChatExtensionEnabled(accessor: ServicesAccessor): Promise<void> {
    const chatExtensionId = accessor.get(IProductService).defaultChatAgent?.chatExtensionId;
    if (!chatExtensionId) {
        return;
    }

    const extensionsWorkbenchService = accessor.get(IExtensionsWorkbenchService);
    const extensionEnablementService = accessor.get(IWorkbenchExtensionEnablementService);
    const progressService = accessor.get(IProgressService);

    const localExtensions = await extensionsWorkbenchService.queryLocal();
    const chatExtension = localExtensions.find((e) => ExtensionIdentifier.equals(e.identifier.id, chatExtensionId));
    if (!chatExtension?.local || extensionEnablementService.isEnabled(chatExtension.local)) {
        return;
    }

    await progressService.withProgress(
        { location: ProgressLocation.Window, title: localize('enableChatForByok', 'Enabling AI features…') },
        async () => {
            await extensionsWorkbenchService.setEnablement([chatExtension], EnablementState.EnabledGlobally);
            await extensionsWorkbenchService.updateRunningExtensions(
                localize('enableChatForByokReason', 'Enabling AI features')
            );
        }
    );
}

class ChatManagementActionsContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.chatManagementActions';

    constructor(
        @ILanguageModelsConfigurationService
        private readonly languageModelsConfigurationService: ILanguageModelsConfigurationService
    ) {
        super();
        this.registerChatManagementActions();
        this._register(registerModelRouterDecisionCommands());
        this.registerLanguageModelsEditorTitleActions();
    }

    private registerChatManagementActions() {
        this._register(
            registerAction2(
                class extends Action2 {
                    constructor() {
                        super({
                            id: MANAGE_CHAT_COMMAND_ID,
                            title: localize2('openAiManagement', 'Manage Language Models'),
                            category: CHAT_CATEGORY,
                            precondition: LANGUAGE_MODELS_ENTITLEMENT_PRECONDITION,
                            f1: true
                        });
                    }
                    async run(
                        accessor: ServicesAccessor,
                        searchQuery?: string,
                        sessionType?: string,
                        editorId?: string,
                        modelRouterFile?: URI
                    ) {
                        const editorService = accessor.get(IEditorService);
                        const configurationService = accessor.get(IConfigurationService);
                        const chatEntitlementService = accessor.get(IChatEntitlementService);
                        // Without an explicit harness, use the one the last focused chat selects models for.
                        const modelsSessionType =
                            sessionType ??
                            accessor.get(IChatWidgetService).lastFocusedWidget?.input.modelTargetSessionType ??
                            accessor.get(ICustomizationHarnessService).activeHarness.get();
                        await ensureChatExtensionEnabled(accessor);
                        const pane = await editorService.openEditor(new ModelsManagementEditorInput(), {
                            pinned: true
                        });
                        if (pane instanceof ModelsManagementEditor) {
                            pane.setSessionType(modelsSessionType);
                            if (searchQuery) {
                                pane.search(searchQuery);
                            }
                        }

                        // Model routers open as a second editor, beside the models of the agent that reads them and beside
                        // every model, in a window that has an editor for them. A search is for the models.
                        const offersRouters =
                            configurationService.getValue(ModelRouterEnabledSettingId) === true &&
                            !chatEntitlementService.sentiment.hidden &&
                            (modelsSessionType === undefined || modelsSessionType === SessionType.AgentHostCopilot) &&
                            hasModelRoutersEditor();
                        if (!offersRouters) {
                            return pane;
                        }
                        const showRouters = !searchQuery && editorId === MODEL_ROUTERS_EDITOR_ID;
                        const options: IModelRoutersEditorOptions = {
                            pinned: true,
                            inactive: !showRouters,
                            modelRouterFile: showRouters ? modelRouterFile : undefined
                        };
                        const routersPane = await editorService.openEditor(new ModelRoutersEditorInput(), options);
                        return showRouters ? routersPane : pane;
                    }
                }
            )
        );

        this._register(
            registerAction2(
                class extends Action2 {
                    constructor() {
                        super({
                            id: 'chat.models.action.clearSearchResults',
                            precondition: CONTEXT_MODELS_EDITOR,
                            keybinding: {
                                primary: KeyCode.Escape,
                                weight: KeybindingWeight.EditorContrib,
                                when: CONTEXT_MODELS_SEARCH_FOCUS
                            },
                            title: localize2('models.clearResults', 'Clear Models Search Results')
                        });
                    }

                    run(accessor: ServicesAccessor) {
                        const activeEditorPane = accessor.get(IEditorService).activeEditorPane;
                        if (activeEditorPane instanceof ModelsManagementEditor) {
                            activeEditorPane.clearSearch();
                        }
                        return null;
                    }
                }
            )
        );

        const openLanguageModelsJsonWhen = ContextKeyExpr.and(
            CONTEXT_MODELS_EDITOR,
            LANGUAGE_MODELS_ENTITLEMENT_PRECONDITION
        );
        this._register(
            registerAction2(
                class extends Action2 {
                    constructor() {
                        super({
                            id: 'workbench.action.openLanguageModelsJson',
                            title: localize2('openLanguageModelsJson', 'Open Language Models (JSON)'),
                            category: CHAT_CATEGORY,
                            precondition: LANGUAGE_MODELS_ENTITLEMENT_PRECONDITION,
                            icon: languageModelsOpenSettingsIcon,
                            f1: true,
                            menu: [
                                {
                                    id: MenuId.EditorTitle,
                                    when: openLanguageModelsJsonWhen,
                                    group: 'navigation',
                                    order: 1
                                },
                                {
                                    id: MenuId.ModalEditorEditorTitle,
                                    when: openLanguageModelsJsonWhen,
                                    group: 'navigation',
                                    order: 1
                                }
                            ]
                        });
                    }

                    async run(accessor: ServicesAccessor) {
                        const languageModelsConfigurationService = accessor.get(ILanguageModelsConfigurationService);
                        await languageModelsConfigurationService.configureLanguageModels();
                    }
                }
            )
        );
    }

    private registerLanguageModelsEditorTitleActions() {
        const modelsConfigurationFile = this.languageModelsConfigurationService.configurationFile;
        const openModelsManagementEditorWhen = ContextKeyExpr.and(
            CONTEXT_MODELS_EDITOR.toNegated(),
            ResourceContextKey.Resource.isEqualTo(modelsConfigurationFile.toString()),
            ContextKeyExpr.not('isInDiffEditor'),
            LANGUAGE_MODELS_ENTITLEMENT_PRECONDITION
        );

        MenuRegistry.appendMenuItem(MenuId.EditorTitle, {
            command: {
                id: MANAGE_CHAT_COMMAND_ID,
                title: localize2('openAiManagement', 'Manage Language Models'),
                icon: languageModelsOpenSettingsIcon
            },
            when: openModelsManagementEditorWhen,
            group: 'navigation',
            order: 1
        });
    }
}

registerWorkbenchContribution2(
    ChatManagementActionsContribution.ID,
    ChatManagementActionsContribution,
    WorkbenchPhase.AfterRestored
);
