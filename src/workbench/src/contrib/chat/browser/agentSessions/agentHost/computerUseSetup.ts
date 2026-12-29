/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getComputerUseActivationMessage } from '@vswork/agents/common/meta/computerUse.js';
import { localize } from '@vswork/core/nls.js';

export function getComputerUseSetupCardText(): { readonly title: string; readonly message: string } {
    return {
        title: localize(
            'computerUseSetup.card.title',
            'Computer Use needs permission to control apps and capture their windows.'
        ),
        message: localize(
            'computerUseSetup.card.message',
            'Copilot continues your task once macOS confirms both permissions.'
        )
    };
}

/** The text of the chat card that asks to turn on Computer Use, live or restored. The message is Markdown source. */
export function getComputerUseActivationCardText(reason: string | undefined): {
    readonly title: string;
    readonly message: string;
} {
    return {
        title: localize('computerUseActivation.card.title', 'Turn on Computer Use?'),
        message: getComputerUseActivationMessage(reason)
    };
}
