/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { localize, localize2 } from '@vswork/core/nls.js';
import { AccessibleViewRegistry } from '@vswork/platform/accessibility/browser/accessibleViewRegistry.js';
import { Action2, MenuRegistry, registerAction2 } from '@vswork/platform/actions/common/actions.js';
import { SyncDescriptor } from '@vswork/platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { Registry } from '@vswork/platform/registry/common/platform.js';
import { registerIcon } from '@vswork/platform/theme/common/iconRegistry.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '@vswork/workbench/browser/editor.js';
import {
    IWorkbenchContribution,
    registerWorkbenchContribution2,
    WorkbenchPhase
} from '@vswork/workbench/common/contributions.js';
import { EditorExtensions, IEditorFactoryRegistry } from '@vswork/workbench/common/editor.js';
import { NEW_UNTITLED_FILE_COMMAND_ID } from '@vswork/workbench/contrib/files/browser/fileConstants.js';
import {
    EmptyFileEditorInput,
    EmptyFileEditorSerializer
} from '@vswork/workbench/contrib/sessions/browser/emptyFileEditorInput.js';
import { IEditorService } from '@vswork/workbench/services/editor/common/editorService.js';
import {
    AgentWorkbenchLayout,
    ISessionsHostLayoutService
} from '@vswork/workbench/services/sessions/browser/sessionsHostLayoutService.js';

import { AgentsWindowMenus } from '../../../browser/agentsWindowMenus.js';
import {
    EmptyFileEditor,
    EmptyFileEditorFocusedContext,
    OPEN_FILE_IN_EMPTY_EDITOR_COMMAND_ID
} from './emptyFileEditor.js';
import { EmptyFileEditorAccessibilityHelp } from './emptyFileEditorAccessibility.js';
import { EmptyFileEditorSearchPickerFocusedContext } from './emptyFileEditorSearch.js';

/**
 * Registers the empty-file editor and
 * its serializer, but only in the desktop layout where the "Files" add-tab flow uses it.
 * Registered at startup (before editor restore) so persisted empty-file tabs can be deserialized.
 * Opening it is owned by `addTabActions.ts`'s "Files" action.
 */
class DesktopEmptyFileEditorContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.sessions.desktopEmptyFileEditor';

    constructor(@ISessionsHostLayoutService layoutService: ISessionsHostLayoutService) {
        super();

        if (layoutService.agentWorkbenchLayout !== AgentWorkbenchLayout.Desktop) {
            return;
        }

        this._register(
            Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
                EditorPaneDescriptor.create(
                    EmptyFileEditor,
                    EmptyFileEditor.ID,
                    localize('emptyFileEditor.label', 'File')
                ),
                [new SyncDescriptor(EmptyFileEditorInput)]
            )
        );

        this._register(
            Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(
                EmptyFileEditorInput.ID,
                EmptyFileEditorSerializer
            )
        );
    }
}

registerWorkbenchContribution2(
    DesktopEmptyFileEditorContribution.ID,
    DesktopEmptyFileEditorContribution,
    WorkbenchPhase.BlockStartup
);
AccessibleViewRegistry.register(new EmptyFileEditorAccessibilityHelp());
registerAction2(
    class extends Action2 {
        constructor() {
            super({
                id: OPEN_FILE_IN_EMPTY_EDITOR_COMMAND_ID,
                title: localize2('emptyFileEditor.openFile', 'Open File...'),
                icon: registerIcon(
                    'sessions-open-file',
                    Codicon.goToFile,
                    localize('emptyFileEditor.openFileIcon', 'Icon for opening a file from the Files editor.')
                ),
                keybinding: {
                    weight: KeybindingWeight.SessionsContrib,
                    when: EmptyFileEditorFocusedContext,
                    primary: KeyMod.CtrlCmd | KeyCode.KeyP
                },
                menu: { id: AgentsWindowMenus.EmptyFileEditorActions, group: 'navigation', order: 1 }
            });
        }

        run(accessor: ServicesAccessor, context?: EmptyFileEditor): void {
            const editor = context ?? accessor.get(IEditorService).activeEditorPane;
            if (editor instanceof EmptyFileEditor) {
                editor.openFile();
            }
        }
    }
);
MenuRegistry.appendMenuItem(AgentsWindowMenus.EmptyFileEditorActions, {
    command: {
        id: NEW_UNTITLED_FILE_COMMAND_ID,
        title: localize2('emptyFileEditor.newFile', 'New File'),
        icon: Codicon.newFile
    },
    group: 'navigation',
    order: 2
});
// The search picker renders outside the editor area, where Cmd+N otherwise starts a new session.
KeybindingsRegistry.registerKeybindingRule({
    id: NEW_UNTITLED_FILE_COMMAND_ID,
    weight: KeybindingWeight.SessionsContrib + 1,
    when: EmptyFileEditorSearchPickerFocusedContext,
    primary: KeyMod.CtrlCmd | KeyCode.KeyN
});
