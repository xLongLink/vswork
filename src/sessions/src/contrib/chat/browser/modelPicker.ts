/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize2 } from '@vswork/core/nls.js';
import { Action2, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IsSessionsWindowContext } from '@vswork/workbench/common/contextkeys.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '@vswork/workbench/common/contributions.js';
import {
    ModelComparisonAvailableContext,
    ModelComparisonPickerFocusedContext
} from '@vswork/workbench/contrib/chat/browser/widget/input/modelPicker/modelPickerComparison.js';
import { ChatContextKeys } from '@vswork/workbench/contrib/chat/common/actions/chatContextKeys.js';
import {
    ModelPickerToolbarsContribution,
    registerModelPickerAction
} from '@vswork/workbench/contrib/sessions/browser/chat/modelPicker.js';
import { resolveGridCommandView } from '@vswork/workbench/contrib/sessions/browser/sessionCommandTarget.js';
import { COMPARE_SESSION_MODELS_COMMAND_ID } from '@vswork/workbench/contrib/sessions/common/sessionCommands.js';
import { ISessionsPartService } from '@vswork/workbench/services/sessions/browser/sessionsPartService.js';

registerModelPickerAction();

// -- Action --

registerAction2(
    class extends Action2 {
        constructor() {
            const precondition = ContextKeyExpr.and(
                IsSessionsWindowContext,
                ChatContextKeys.enabled,
                ModelComparisonAvailableContext
            );
            super({
                id: COMPARE_SESSION_MODELS_COMMAND_ID,
                title: localize2('sessions.compareModels', 'Compare Models'),
                f1: true,
                precondition,
                keybinding: {
                    weight: KeybindingWeight.SessionsContrib,
                    primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyM,
                    when: ContextKeyExpr.and(
                        precondition,
                        ContextKeyExpr.or(
                            ChatContextKeys.inputHasFocus,
                            ChatContextKeys.inChatComposer,
                            ModelComparisonPickerFocusedContext
                        )
                    )
                }
            });
        }
        override run(accessor: ServicesAccessor): void {
            const parts = accessor.get(ISessionsPartService);
            (parts.getFocusedSessionView() ?? resolveGridCommandView(accessor))?.openModelComparison();
        }
    }
);

registerWorkbenchContribution2(
    ModelPickerToolbarsContribution.ID,
    ModelPickerToolbarsContribution,
    WorkbenchPhase.BlockRestore
);
