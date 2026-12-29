/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { compare } from '@vswork/core/common/strings.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { IQuickPickSeparator } from '@vswork/platform/quickinput/common/quickInput.js';

import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import {
    IPromptFileVariableEntry,
    PromptFileVariableKind,
    toPromptFileVariableEntry
} from '../../common/attachments/chatVariableEntries.js';
import { getCleanPromptName } from '../../common/promptSyntax/config/promptFileLocations.js';
import { PromptsType } from '../../common/promptSyntax/promptTypes.js';
import { IPromptsService } from '../../common/promptSyntax/service/promptsService.js';
import { CHAT_CATEGORY } from '../actions/chatActions.js';
import {
    IChatContextPicker,
    IChatContextPickerItem,
    IChatContextPickerPickItem
} from '../attachments/chatContextPickService.js';
import { IChatWidget } from '../chat.js';
import { PromptFilePickers } from './pickers/promptFilePickers.js';

/**
 * Action ID for the `Attach Instruction` action.
 */
export const ATTACH_INSTRUCTIONS_ACTION_ID = 'workbench.action.chat.attach.instructions';

/**
 * Action ID for the `Configure Instruction` action.
 */
export const CONFIGURE_INSTRUCTIONS_ACTION_ID = 'workbench.action.chat.configure.instructions';

class ManageInstructionsFilesAction extends Action2 {
    constructor() {
        super({
            id: CONFIGURE_INSTRUCTIONS_ACTION_ID,
            title: localize2('configure-instructions', 'Configure Instructions & Rules...'),
            shortTitle: localize2('configure-instructions.short', 'Instructions & Rules'),
            icon: Codicon.bookmark,
            f1: true,
            precondition: ChatContextKeys.enabled,
            category: CHAT_CATEGORY
        });
    }

    public override async run(accessor: ServicesAccessor): Promise<void> {
        const openerService = accessor.get(IOpenerService);
        const instaService = accessor.get(IInstantiationService);

        const pickers = instaService.createInstance(PromptFilePickers);

        const placeholder = localize(
            'commands.prompt.manage-dialog.placeholder',
            'Select the instructions file to open'
        );

        const result = await pickers.selectPromptFile({
            placeholder,
            type: PromptsType.instructions,
            optionEdit: false
        });
        if (result !== undefined) {
            await openerService.open(result.promptFile);
        }
    }
}

/**
 * Helper to register the `Attach Prompt` action.
 */
export function registerAttachPromptActions(): DisposableStore {
    const store = new DisposableStore();
    store.add(registerAction2(ManageInstructionsFilesAction));

    return store;
}

export class ChatInstructionsPickerPick implements IChatContextPickerItem {
    readonly type = 'pickerPick';
    readonly label = localize('chatContext.attach.instructions.label', 'Instructions...');
    readonly icon = Codicon.bookmark;
    readonly commandId = ATTACH_INSTRUCTIONS_ACTION_ID;

    constructor(@IPromptsService private readonly promptsService: IPromptsService) {}

    isEnabled(widget: IChatWidget): Promise<boolean> | boolean {
        return !!widget.attachmentCapabilities.supportsInstructionAttachments;
    }

    asPicker(): IChatContextPicker {
        const picks = this.promptsService
            .listPromptFiles(PromptsType.instructions, CancellationToken.None)
            .then((value) => {
                const result: (IChatContextPickerPickItem | IQuickPickSeparator)[] = [];

                value = value.slice(0).sort((a, b) => compare(a.storage, b.storage));

                let storageType: string | undefined;

                for (const promptsPath of value) {
                    if (storageType !== promptsPath.storage) {
                        storageType = promptsPath.storage;
                        result.push({
                            type: 'separator',
                            label: this.promptsService.getPromptLocationLabel(promptsPath)
                        });
                    }

                    result.push({
                        label: promptsPath.name ?? getCleanPromptName(promptsPath.uri),
                        asAttachment: (): IPromptFileVariableEntry => {
                            return toPromptFileVariableEntry(promptsPath.uri, PromptFileVariableKind.Instruction);
                        }
                    });
                }
                return result;
            });

        return {
            placeholder: localize('placeholder', 'Select instructions files to attach'),
            picks,
            configure: {
                label: localize('configureInstructions', 'Configure Instructions...'),
                commandId: CONFIGURE_INSTRUCTIONS_ACTION_ID
            }
        };
    }
}
