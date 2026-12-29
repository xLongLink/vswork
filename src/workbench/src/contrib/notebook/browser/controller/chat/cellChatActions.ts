/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { Iterable } from '@vswork/core/common/iterator.js';
import { KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorAction2 } from '@vswork/editor/browser/editorExtensions.js';
import { MenuId, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { InputFocusedContextKey } from '@vswork/platform/contextkey/common/contextkeys.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';

import { IEditorService } from '../../../../../services/editor/common/editorService.js';
import { ChatContextKeys } from '../../../../chat/common/actions/chatContextKeys.js';
import { InlineChatController } from '../../../../inlineChat/browser/inlineChatController.js';
import {
    CTX_INLINE_CHAT_REQUEST_IN_PROGRESS,
    CTX_INLINE_CHAT_VISIBLE
} from '../../../../inlineChat/common/inlineChat.js';
import { CellKind, NotebookSetting } from '../../../common/notebookCommon.js';
import { NOTEBOOK_EDITOR_EDITABLE, NOTEBOOK_EDITOR_FOCUSED } from '../../../common/notebookContextKeys.js';
import {
    getContextFromActiveEditor,
    getEditorFromArgsOrActivePane,
    INotebookActionContext,
    NotebookAction
} from '../coreActions.js';
import { insertNewCell } from '../insertCellActions.js';
import { CTX_NOTEBOOK_CHAT_HAS_AGENT } from './notebookChatContext.js';

interface IInsertCellWithChatArgs extends INotebookActionContext {
    input?: string;
    autoSend?: boolean;
    source?: string;
}

async function startChat(
    accessor: ServicesAccessor,
    context: INotebookActionContext,
    index: number,
    input?: string,
    autoSend?: boolean,
    source?: string
) {
    const configurationService = accessor.get(IConfigurationService);
    const commandService = accessor.get(ICommandService);

    if (
        configurationService.getValue<boolean>(NotebookSetting.cellGenerate) ||
        configurationService.getValue<boolean>(NotebookSetting.cellChat)
    ) {
        const activeCell = context.notebookEditor.getActiveCell();
        const targetCell =
            activeCell?.getTextLength() === 0 && source !== 'insertToolbar'
                ? activeCell
                : insertNewCell(accessor, context, CellKind.Code, 'below', true);

        if (targetCell) {
            targetCell.enableAutoLanguageDetection();
            await context.notebookEditor.revealFirstLineIfOutsideViewport(targetCell);
            const codeEditor = context.notebookEditor.codeEditors.find((ce) => ce[0] === targetCell)?.[1];
            if (codeEditor) {
                codeEditor.focus();
                commandService.executeCommand('inlineChat.start')?.catch(onUnexpectedError);
            }
        }
    }
}

registerAction2(
    class extends NotebookAction {
        constructor() {
            super({
                id: 'notebook.cell.chat.start',
                title: {
                    value: '$(sparkle) ' + localize('notebookActions.menu.insertCodeCellWithChat', 'Generate'),
                    original: '$(sparkle) Generate'
                },
                tooltip: localize('notebookActions.menu.insertCodeCellWithChat.tooltip', 'Start Chat to Generate Code'),
                metadata: {
                    description: localize(
                        'notebookActions.menu.insertCodeCellWithChat.tooltip',
                        'Start Chat to Generate Code'
                    ),
                    args: [
                        {
                            name: 'args',
                            schema: {
                                type: 'object',
                                required: ['index'],
                                properties: {
                                    index: { type: 'number' },
                                    input: { type: 'string' },
                                    autoSend: { type: 'boolean' }
                                }
                            }
                        }
                    ]
                },
                f1: false,
                keybinding: {
                    when: ContextKeyExpr.and(
                        NOTEBOOK_EDITOR_FOCUSED,
                        NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true),
                        ContextKeyExpr.not(InputFocusedContextKey),
                        CTX_NOTEBOOK_CHAT_HAS_AGENT,
                        ContextKeyExpr.or(
                            ContextKeyExpr.equals(`config.${NotebookSetting.cellChat}`, true),
                            ContextKeyExpr.equals(`config.${NotebookSetting.cellGenerate}`, true)
                        )
                    ),
                    weight: KeybindingWeight.WorkbenchContrib,
                    primary: KeyMod.CtrlCmd | KeyCode.KeyI,
                    secondary: [KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyI)]
                },
                menu: [
                    {
                        id: MenuId.NotebookCellBetween,
                        group: 'inline',
                        order: -1,
                        when: ContextKeyExpr.and(
                            NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true),
                            CTX_NOTEBOOK_CHAT_HAS_AGENT,
                            ContextKeyExpr.or(
                                ContextKeyExpr.equals(`config.${NotebookSetting.cellChat}`, true),
                                ContextKeyExpr.equals(`config.${NotebookSetting.cellGenerate}`, true)
                            )
                        )
                    }
                ]
            });
        }

        override getEditorContextFromArgsOrActive(
            accessor: ServicesAccessor,
            ...args: unknown[]
        ): IInsertCellWithChatArgs | undefined {
            const [firstArg] = args;
            if (!firstArg) {
                const notebookEditor = getEditorFromArgsOrActivePane(accessor);
                if (!notebookEditor) {
                    return undefined;
                }

                const activeCell = notebookEditor.getActiveCell();
                if (!activeCell) {
                    return undefined;
                }

                return { cell: activeCell, notebookEditor, input: undefined, autoSend: undefined };
            }

            if (typeof firstArg !== 'object' || !('index' in firstArg) || typeof firstArg.index !== 'number') {
                return undefined;
            }

            const notebookEditor = getEditorFromArgsOrActivePane(accessor);
            if (!notebookEditor) {
                return undefined;
            }

            const cell = firstArg.index <= 0 ? undefined : notebookEditor.cellAt(firstArg.index - 1);

            return {
                cell,
                notebookEditor,
                input: 'input' in firstArg && typeof firstArg.input === 'string' ? firstArg.input : undefined,
                autoSend:
                    'autoSend' in firstArg && typeof firstArg.autoSend === 'boolean' ? firstArg.autoSend : undefined
            };
        }

        async runWithContext(accessor: ServicesAccessor, context: IInsertCellWithChatArgs) {
            const index = Math.max(0, context.cell ? context.notebookEditor.getCellIndex(context.cell) + 1 : 0);
            await startChat(accessor, context, index, context.input, context.autoSend, context.source);
        }
    }
);

registerAction2(
    class extends NotebookAction {
        constructor() {
            super({
                id: 'notebook.cell.chat.startAtTop',
                title: {
                    value: '$(sparkle) ' + localize('notebookActions.menu.insertCodeCellWithChat', 'Generate'),
                    original: '$(sparkle) Generate'
                },
                tooltip: localize('notebookActions.menu.insertCodeCellWithChat.tooltip', 'Start Chat to Generate Code'),
                f1: false,
                menu: [
                    {
                        id: MenuId.NotebookCellListTop,
                        group: 'inline',
                        order: -1,
                        when: ContextKeyExpr.and(
                            NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true),
                            CTX_NOTEBOOK_CHAT_HAS_AGENT,
                            ContextKeyExpr.or(
                                ContextKeyExpr.equals(`config.${NotebookSetting.cellChat}`, true),
                                ContextKeyExpr.equals(`config.${NotebookSetting.cellGenerate}`, true)
                            )
                        )
                    }
                ]
            });
        }

        async runWithContext(accessor: ServicesAccessor, context: INotebookActionContext) {
            await startChat(accessor, context, 0, '', false);
        }
    }
);

MenuRegistry.appendMenuItem(MenuId.NotebookToolbar, {
    command: {
        id: 'notebook.cell.chat.start',
        icon: Codicon.sparkle,
        title: localize('notebookActions.menu.insertCode.ontoolbar', 'Generate'),
        tooltip: localize('notebookActions.menu.insertCode.tooltip', 'Start Chat to Generate Code')
    },
    order: -10,
    group: 'navigation/add',
    when: ContextKeyExpr.and(
        NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true),
        ContextKeyExpr.notEquals('config.notebook.insertToolbarLocation', 'betweenCells'),
        ContextKeyExpr.notEquals('config.notebook.insertToolbarLocation', 'hidden'),
        CTX_NOTEBOOK_CHAT_HAS_AGENT,
        ContextKeyExpr.or(
            ContextKeyExpr.equals(`config.${NotebookSetting.cellChat}`, true),
            ContextKeyExpr.equals(`config.${NotebookSetting.cellGenerate}`, true)
        )
    )
});

export class AcceptChangesAndRun extends EditorAction2 {
    constructor() {
        super({
            id: 'notebook.inlineChat.acceptChangesAndRun',
            title: localize2('notebook.apply1', 'Accept and Run'),
            shortTitle: localize('notebook.apply2', 'Accept & Run'),
            tooltip: localize('notebook.apply3', 'Accept the changes and run the cell'),
            icon: Codicon.check,
            f1: true,
            precondition: ContextKeyExpr.and(NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true), CTX_INLINE_CHAT_VISIBLE),
            keybinding: undefined,
            menu: [
                {
                    id: MenuId.ChatEditorInlineExecute,
                    group: '0_main',
                    order: 2,
                    when: ContextKeyExpr.and(
                        NOTEBOOK_EDITOR_EDITABLE.isEqualTo(true),
                        ChatContextKeys.inputHasText.toNegated(),
                        CTX_INLINE_CHAT_REQUEST_IN_PROGRESS.toNegated()
                    )
                }
            ]
        });
    }

    override runEditorCommand(accessor: ServicesAccessor, codeEditor: ICodeEditor) {
        const editor = getContextFromActiveEditor(accessor.get(IEditorService));
        const ctrl = InlineChatController.get(codeEditor);

        if (!editor || !ctrl) {
            return;
        }

        const matchedCell = editor.notebookEditor.codeEditors.find((e) => e[1] === codeEditor);
        const cell = matchedCell?.[0];

        if (!cell) {
            return;
        }

        ctrl.acceptSession()?.catch(onUnexpectedError);
        return editor.notebookEditor.executeNotebookCells(Iterable.single(cell));
    }
}
registerAction2(AcceptChangesAndRun);
