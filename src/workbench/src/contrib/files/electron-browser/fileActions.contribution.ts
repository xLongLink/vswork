/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyChord, KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { Schemas } from '@vswork/core/common/network.js';
import { isMacintosh, isWindows } from '@vswork/core/common/platform.js';
import { URI } from '@vswork/core/common/uri.js';
import * as nls from '@vswork/core/nls.js';
import { EditorContextKeys } from '@vswork/editor/common/editorContextKeys.js';
import { MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { ContextKeyExpr } from '@vswork/platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '@vswork/platform/instantiation/common/instantiation.js';
import { KeybindingsRegistry, KeybindingWeight } from '@vswork/platform/keybinding/common/keybindingsRegistry.js';
import { IListService } from '@vswork/platform/list/browser/listService.js';
import { INativeHostService } from '@vswork/platform/native/common/native.js';
import { IWorkspaceContextService } from '@vswork/platform/workspace/common/workspace.js';

import { ResourceContextKey } from '../../../common/contextkeys.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../common/editor.js';
import { IEditorGroupsService } from '../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { appendEditorTitleContextMenuItem, appendToCommandPalette } from '../browser/fileActions.contribution.js';
import { getMultiSelectedResources, IExplorerService } from '../browser/files.js';
import { revealResourcesInOS } from './fileCommands.js';

const REVEAL_IN_OS_COMMAND_ID = 'revealFileInOS';
const REVEAL_IN_OS_LABEL = isWindows
    ? nls.localize2('revealInWindows', 'Reveal in File Explorer')
    : isMacintosh
      ? nls.localize2('revealInMac', 'Reveal in Finder')
      : nls.localize2('openContainer', 'Open Containing Folder');
const REVEAL_IN_OS_WHEN_CONTEXT = ContextKeyExpr.or(
    ResourceContextKey.Scheme.isEqualTo(Schemas.file),
    ResourceContextKey.Scheme.isEqualTo(Schemas.vscodeUserData)
);

KeybindingsRegistry.registerCommandAndKeybindingRule({
    id: REVEAL_IN_OS_COMMAND_ID,
    weight: KeybindingWeight.WorkbenchContrib,
    when: EditorContextKeys.focus.toNegated(),
    primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyR,
    win: { primary: KeyMod.Shift | KeyMod.Alt | KeyCode.KeyR },
    handler: (accessor: ServicesAccessor, resource: URI | object) => {
        const resources = getMultiSelectedResources(
            resource,
            accessor.get(IListService),
            accessor.get(IEditorService),
            accessor.get(IEditorGroupsService),
            accessor.get(IExplorerService)
        );
        revealResourcesInOS(resources, accessor.get(INativeHostService), accessor.get(IWorkspaceContextService));
    }
});

const REVEAL_ACTIVE_FILE_IN_OS_COMMAND_ID = 'workbench.action.files.revealActiveFileInWindows';

KeybindingsRegistry.registerCommandAndKeybindingRule({
    weight: KeybindingWeight.WorkbenchContrib,
    when: undefined,
    primary: KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyR),
    id: REVEAL_ACTIVE_FILE_IN_OS_COMMAND_ID,
    handler: (accessor: ServicesAccessor) => {
        const editorService = accessor.get(IEditorService);
        const activeInput = editorService.activeEditor;
        const resource = EditorResourceAccessor.getOriginalUri(activeInput, {
            filterByScheme: [Schemas.file],
            supportSideBySide: SideBySideEditor.PRIMARY
        });
        const resources = resource ? [resource] : [];
        revealResourcesInOS(resources, accessor.get(INativeHostService), accessor.get(IWorkspaceContextService));
    }
});

appendEditorTitleContextMenuItem(
    REVEAL_IN_OS_COMMAND_ID,
    REVEAL_IN_OS_LABEL.value,
    REVEAL_IN_OS_WHEN_CONTEXT,
    '2_files',
    false,
    0
);

// Menu registration - open editors

const revealInOsCommand = { id: REVEAL_IN_OS_COMMAND_ID, title: REVEAL_IN_OS_LABEL.value };
MenuRegistry.appendMenuItem(MenuId.OpenEditorsContext, {
    group: 'navigation',
    order: 20,
    command: revealInOsCommand,
    when: REVEAL_IN_OS_WHEN_CONTEXT
});
MenuRegistry.appendMenuItem(MenuId.OpenEditorsContextShare, {
    title: nls.localize('miShare', 'Share'),
    submenu: MenuId.MenubarShare,
    group: 'share',
    order: 3
});

// Menu registration - explorer

MenuRegistry.appendMenuItem(MenuId.ExplorerContext, {
    group: 'navigation',
    order: 20,
    command: revealInOsCommand,
    when: REVEAL_IN_OS_WHEN_CONTEXT
});

// Command Palette

const category = nls.localize2('filesCategory', 'File');
appendToCommandPalette(
    { id: REVEAL_IN_OS_COMMAND_ID, title: REVEAL_IN_OS_LABEL, category: category },
    REVEAL_IN_OS_WHEN_CONTEXT
);

// Menu registration - chat resources

for (const menuId of [
    MenuId.ChatAttachmentsContext,
    MenuId.ChatInlineResourceAnchorContext,
    MenuId.ChatInputResourceAttachmentContext,
    MenuId.ChatImageContext
]) {
    MenuRegistry.appendMenuItem(menuId, {
        group: 'navigation',
        order: 30,
        command: revealInOsCommand,
        when: ResourceContextKey.Scheme.isEqualTo(Schemas.file)
    });
}
