/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDisposable } from '@vswork/core/common/lifecycle.js';
import { themeColorFromId } from '@vswork/core/common/themables.js';
import { ICodeEditorService } from '@vswork/editor/browser/services/codeEditorService.js';
import { TrackedRangeStickiness } from '@vswork/editor/common/model.js';

import { chatSlashCommandBackground, chatSlashCommandForeground } from '../../../../common/widget/chatColors.js';
import { dynamicVariableDecorationType } from '../../../attachments/chatDynamicVariables.js';

export function registerChatInputReferenceDecorationType(
    codeEditorService: ICodeEditorService,
    decorationType = dynamicVariableDecorationType
): IDisposable {
    return codeEditorService.registerDecorationType('chat', decorationType, {
        color: themeColorFromId(chatSlashCommandForeground),
        backgroundColor: themeColorFromId(chatSlashCommandBackground),
        borderRadius: '3px',
        rangeBehavior: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
    });
}
