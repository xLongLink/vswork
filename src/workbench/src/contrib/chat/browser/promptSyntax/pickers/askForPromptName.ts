/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isValidBasename } from '@vswork/core/common/extpath.js';
import Severity from '@vswork/core/common/severity.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import { ServicesAccessor } from '@vswork/editor/browser/editorExtensions.js';
import { IFileService } from '@vswork/platform/files/common/files.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';

import { getPromptFileExtension } from '../../../common/promptSyntax/config/promptFileLocations.js';
import { PromptsType } from '../../../common/promptSyntax/promptTypes.js';

/**
 * Asks the user for a file name.
 */
export async function askForPromptFileName(
    accessor: ServicesAccessor,
    type: PromptsType,
    selectedFolder: URI,
    existingFileName?: string,
    fileExtensionOverride?: string
): Promise<string | undefined> {
    const quickInputService = accessor.get(IQuickInputService);
    const fileService = accessor.get(IFileService);

    const sanitizeInput = (input: string) => {
        const trimmedName = input.trim();
        if (!trimmedName) {
            return undefined;
        }

        const fileExtension = fileExtensionOverride ?? getPromptFileExtension(type);
        return trimmedName.endsWith(fileExtension) ? trimmedName : `${trimmedName}${fileExtension}`;
    };

    const validateInput = async (value: string) => {
        const fileName = sanitizeInput(value);
        if (!fileName) {
            return {
                content: localize('askForPromptFileName.error.empty', 'Please enter a name.'),
                severity: Severity.Warning
            };
        }

        if (!isValidBasename(fileName)) {
            return {
                content: localize('askForPromptFileName.error.invalid', 'The name contains invalid characters.'),
                severity: Severity.Error
            };
        }

        const fileUri = URI.joinPath(selectedFolder, fileName);
        if (await fileService.exists(fileUri)) {
            return {
                content: localize('askForPromptFileName.error.exists', 'A file for the given name already exists.'),
                severity: Severity.Error
            };
        }

        return undefined;
    };
    const placeHolder = existingFileName ? getPlaceholderStringForRename(type) : getPlaceholderStringForNew(type);
    const result = await quickInputService.input({ placeHolder, validateInput, value: existingFileName });
    if (!result) {
        return undefined;
    }

    return sanitizeInput(result);
}

function getPlaceholderStringForNew(type: PromptsType): string {
    switch (type) {
        case PromptsType.instructions:
            return localize('askForInstructionsFileName.placeholder', 'Enter the name of the instructions file');
        case PromptsType.prompt:
            return localize('askForPromptFileName.placeholder', 'Enter the name of the prompt file');
        case PromptsType.agent:
            return localize('askForAgentFileName.placeholder', 'Enter the name of the agent file');
        default:
            throw new Error('Unknown prompt type');
    }
}

function getPlaceholderStringForRename(type: PromptsType): string {
    switch (type) {
        case PromptsType.instructions:
            return localize(
                'askForRenamedInstructionsFileName.placeholder',
                'Enter a new name of the instructions file'
            );
        case PromptsType.prompt:
            return localize('askForRenamedPromptFileName.placeholder', 'Enter a new name of the prompt file');
        case PromptsType.agent:
            return localize('askForRenamedAgentFileName.placeholder', 'Enter a new name of the agent file');
        default:
            throw new Error('Unknown prompt type');
    }
}
