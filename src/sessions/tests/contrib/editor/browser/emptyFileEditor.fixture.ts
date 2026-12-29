/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../../../../src/browser/parts/media/editorPart.css';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { KeyCode, KeyMod } from '@vswork/core/common/keyCodes.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { IMenuService } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { TestThemeService } from '@vswork/platform/tests/theme/common/testThemeService.js';
import { IThemeService } from '@vswork/platform/theme/common/themeService.js';
import { NEW_UNTITLED_FILE_COMMAND_ID } from '@vswork/workbench/contrib/files/browser/fileConstants.js';
import { IEditorGroup } from '@vswork/workbench/services/editor/common/editorGroupsService.js';
import {
    ComponentFixtureContext,
    defineComponentFixture,
    defineThemedFixtureGroup
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';
import { workbenchInstantiationService } from '@vswork/workbench/tests/browser/workbenchTestServices.js';

import {
    EmptyFileEditor,
    OPEN_FILE_IN_EMPTY_EDITOR_COMMAND_ID
} from '../../../../src/contrib/editor/browser/emptyFileEditor.js';
import { FixtureKeybindingService, FixtureMenuService, IFixtureEntry } from '../../../browser/addTabFixtureUtils.js';

const entries: readonly IFixtureEntry[] = [
    {
        id: OPEN_FILE_IN_EMPTY_EDITOR_COMMAND_ID,
        title: 'Open File...',
        icon: Codicon.goToFile,
        keybinding: KeyMod.CtrlCmd | KeyCode.KeyP
    },
    {
        id: NEW_UNTITLED_FILE_COMMAND_ID,
        title: 'New File',
        icon: Codicon.newFile,
        keybinding: KeyMod.CtrlCmd | KeyCode.KeyN
    }
];

export default defineThemedFixtureGroup(
    { path: 'sessions/emptyFileEditor/' },
    {
        Default: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) => renderEditor(context)
        }),
        Narrow: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) => renderEditor(context, 240)
        }),
        KeyboardFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) => renderEditor(context, 480, 'action')
        }),
        SearchFocused: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) => renderEditor(context, 480, 'search')
        })
    }
);

function renderEditor(context: ComponentFixtureContext, width = 480, focusTarget?: 'action' | 'search'): void {
    const { container, disposableStore, theme } = context;
    container.style.width = `${width}px`;
    container.style.height = '360px';
    container.classList.add('agent-sessions-workbench');
    const instantiationService = workbenchInstantiationService(undefined, disposableStore);
    const themeService = new TestThemeService(theme);
    disposableStore.add(themeService._onThemeChange);
    disposableStore.add(themeService._onFileIconThemeChange);
    disposableStore.add(themeService._onProductIconThemeChange);
    instantiationService.stub(IThemeService, themeService);
    const menuService = new FixtureMenuService(entries);
    menuService.commandService = instantiationService.get(ICommandService);
    instantiationService.stub(IMenuService, menuService);
    instantiationService.stub(IKeybindingService, new FixtureKeybindingService(entries));
    const editor = disposableStore.add(
        instantiationService.createInstance(
            EmptyFileEditor,
            new (class extends mock<IEditorGroup>() {
                override windowId = mainWindow.vscodeWindowId;
            })()
        )
    );
    editor.create(container);
    if (focusTarget) {
        const target = container.querySelector<HTMLElement>(
            focusTarget === 'action' ? '.sessions-add-tab-watermark-entry' : '.empty-file-editor-search input'
        );
        if (!target) {
            throw new Error(`Expected the ${focusTarget} focus target`);
        }
        context.focus(target);
    }
}
