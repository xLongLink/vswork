/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { $, append } from '@vswork/core/browser/dom.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { Event } from '@vswork/core/common/event.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import {
    IMenu,
    IMenuCreateOptions,
    IMenuService,
    MenuId,
    MenuRegistry
} from '@vswork/platform/actions/common/actions.js';
import { MenuService } from '@vswork/platform/actions/common/menuService.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { ContextKeyService } from '@vswork/platform/contextkey/browser/contextKeyService.js';
import { IContextKeyService } from '@vswork/platform/contextkey/common/contextkey.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { TestConfigurationService } from '@vswork/platform/tests/configuration/common/testConfigurationService.js';

import { EmptyEditorGroupAddTab } from '../../../../src/browser/parts/sessions/emptyEditorGroupAddTab.js';
import { workbenchInstantiationService } from '../../workbenchTestServices.js';

suite('Sessions - Empty editor group Add Tab', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    test('lists the list menu entries and keeps the dropdown on the Add Tab menu', () => {
        const disposables = store.add(new DisposableStore());
        const instantiationService = workbenchInstantiationService(undefined, disposables);
        const createdMenus: string[] = [];
        const menuService = disposables.add(
            new MenuService(
                instantiationService.get(ICommandService),
                instantiationService.get(IKeybindingService),
                instantiationService.get(IStorageService)
            )
        );
        instantiationService.stub(
            IMenuService,
            new (class extends mock<IMenuService>() {
                override createMenu(
                    id: MenuId,
                    contextKeyService: IContextKeyService,
                    options?: IMenuCreateOptions
                ): IMenu {
                    createdMenus.push(id.id);
                    return menuService.createMenu(id, contextKeyService, options);
                }
            })()
        );

        const dropdownMenuId = new MenuId('test.emptyEditorGroupAddTab.dropdown');
        const listMenuId = new MenuId('test.emptyEditorGroupAddTab.list');
        disposables.add(
            MenuRegistry.appendMenuItem(dropdownMenuId, {
                command: { id: 'test.browser', title: 'Browser' },
                group: 'navigation',
                order: 1
            })
        );
        disposables.add(
            MenuRegistry.appendMenuItem(dropdownMenuId, {
                command: { id: 'test.search', title: 'Search' },
                group: 'navigation',
                order: 2
            })
        );
        disposables.add(
            MenuRegistry.appendMenuItem(listMenuId, {
                command: { id: 'test.browser', title: 'Browser' },
                group: 'navigation',
                order: 1
            })
        );

        const element = append(mainWindow.document.body, $('.editor-group-container.empty'));
        disposables.add(toDisposable(() => element.remove()));
        disposables.add(
            instantiationService.createInstance(
                EmptyEditorGroupAddTab,
                {
                    id: 1,
                    element,
                    scopedContextKeyService: disposables.add(new ContextKeyService(new TestConfigurationService())),
                    isEmpty: true,
                    onDidModelChange: Event.None
                },
                dropdownMenuId,
                listMenuId
            )
        );

        assert.deepStrictEqual(
            {
                list: [...element.querySelectorAll('.sessions-add-tab-watermark-label')].map(
                    (label) => label.textContent
                ),
                createdMenus
            },
            { list: ['Browser'], createdMenus: [dropdownMenuId.id, listMenuId.id] }
        );
    });
});
