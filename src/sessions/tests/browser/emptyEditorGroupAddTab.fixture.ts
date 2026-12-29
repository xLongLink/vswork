/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import '../../src/browser/parts/media/editorPart.css';
import { $, append } from '@vswork/core/browser/dom.js';
import { Event } from '@vswork/core/common/event.js';
import { IMenuService, MenuId } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IContextViewService } from '@vswork/platform/contextview/browser/contextView.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { EmptyEditorGroupAddTab } from '@vswork/workbench/browser/parts/sessions/emptyEditorGroupAddTab.js';
import {
    ComponentFixtureContext,
    createEditorServices,
    defineComponentFixture,
    defineThemedFixtureGroup,
    registerWorkbenchServices,
    waitForFixtureCondition
} from '@vswork/workbench/tests/browser/componentFixtures/fixtureUtils.js';

import {
    fixtureBrowser,
    fixtureCanvas,
    fixtureCanvasWithDiscover,
    fixtureCanvasWithTitledGroups,
    fixtureChanges,
    FixtureContextViewService,
    fixtureFiles,
    FixtureKeybindingService,
    FixtureMenuService,
    IFixtureEntry
} from './addTabFixtureUtils.js';

const addTabMenu = MenuId.for('sessions.fixture.emptyEditorGroupAddTab');
const addTabListMenu = MenuId.for('sessions.fixture.emptyEditorGroupAddTabList');

interface IFixtureOptions {
    readonly entries: readonly IFixtureEntry[];
    /** Moves keyboard focus to the first row, showing its focus outline. */
    readonly focusFirstEntry?: boolean;
    readonly width?: number;
    /** Width of a docked detail panel beside the group, mirrored into the content right inset. */
    readonly detailPanelWidth?: number;
    readonly openSubmenu?: boolean;
}

export default defineThemedFixtureGroup(
    { path: 'sessions/emptyEditorGroupAddTab/' },
    {
        WithSubmenuEntry: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) =>
                renderEmptyGroup(context, { entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvas] })
        }),
        WithoutSubmenuEntry: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) => renderEmptyGroup(context, { entries: [fixtureChanges, fixtureFiles, fixtureBrowser] })
        }),
        SubmenuOpen: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvas],
                    width: 720,
                    openSubmenu: true
                })
        }),
        SubmenuWithGroupHeader: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvasWithDiscover],
                    width: 960,
                    openSubmenu: true
                })
        }),
        SubmenuWithTitledGroups: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvasWithTitledGroups],
                    width: 960,
                    openSubmenu: true
                })
        }),
        DetailPanelDocked: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvas],
                    width: 720,
                    detailPanelWidth: 300
                })
        }),
        KeyboardFocusedEntry: defineComponentFixture({
            labels: { kind: 'screenshot' },
            additionalThemes: ['darkHighContrast', 'lightHighContrast'],
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvas],
                    focusFirstEntry: true
                })
        }),
        DisabledEntry: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, { ...fixtureFiles, disabled: true }, fixtureBrowser, fixtureCanvas]
                })
        }),
        Narrow: defineComponentFixture({
            labels: { kind: 'screenshot' },
            render: (context) =>
                renderEmptyGroup(context, {
                    entries: [fixtureChanges, fixtureFiles, fixtureBrowser, fixtureCanvas],
                    width: 240
                })
        })
    }
);

async function renderEmptyGroup(context: ComponentFixtureContext, options: IFixtureOptions): Promise<void> {
    const { container, disposableStore, theme } = context;
    container.style.width = `${options.width ?? 480}px`;
    container.style.height = '360px';
    container.style.position = 'relative';
    container.classList.add('agent-sessions-workbench');

    const part = append(container, $('.part.editor'));
    part.style.height = '100%';
    part.style.backgroundColor = 'var(--vscode-editor-background)';
    const content = append(part, $('.content'));
    content.style.height = '100%';
    const groupElement = append(content, $('.editor-group-container.empty.active'));
    groupElement.style.height = '100%';

    if (options.detailPanelWidth) {
        part.style.setProperty('--sessions-editor-content-right-inset', `${options.detailPanelWidth}px`);
        const detailPanel = append(groupElement, $('.fixture-detail-panel'));
        detailPanel.style.cssText = `position: absolute; top: 0; right: 0; bottom: 0; width: ${options.detailPanelWidth}px; box-sizing: border-box; background: var(--vscode-sideBar-background); border-left: 1px solid var(--vscode-widget-border, transparent);`;
    }

    const menuService = new FixtureMenuService(options.entries);
    const instantiationService = createEditorServices(disposableStore, {
        colorTheme: theme,
        additionalServices: (reg) => {
            registerWorkbenchServices(reg);
            reg.defineInstance(IMenuService, menuService);
            reg.defineInstance(IKeybindingService, new FixtureKeybindingService(options.entries));
            reg.defineInstance(IContextViewService, new FixtureContextViewService(container));
        }
    });
    menuService.commandService = instantiationService.get(ICommandService);

    disposableStore.add(
        instantiationService.createInstance(
            EmptyEditorGroupAddTab,
            {
                id: 1,
                element: groupElement,
                scopedContextKeyService: instantiationService.get(IContextKeyService),
                isEmpty: true,
                onDidModelChange: Event.None
            },
            addTabMenu,
            addTabListMenu
        )
    );

    if (options.focusFirstEntry) {
        const firstEntry = groupElement.querySelector<HTMLElement>('.sessions-add-tab-watermark-entry');
        if (!firstEntry) {
            throw new Error('Expected an Add Tab entry to focus');
        }
        context.focus(firstEntry);
    }

    if (options.openSubmenu) {
        const submenuRow = [...groupElement.querySelectorAll<HTMLElement>('.sessions-add-tab-watermark-entry')].find(
            (row) => row.getAttribute('aria-haspopup') === 'menu'
        );
        submenuRow?.dispatchEvent(new MouseEvent('mouseenter'));
        await waitForFixtureCondition(
            () => !!container.querySelector('.fixture-context-view .monaco-menu .action-item'),
            'The hovered Canvas entry did not open its submenu'
        );
    }
}
