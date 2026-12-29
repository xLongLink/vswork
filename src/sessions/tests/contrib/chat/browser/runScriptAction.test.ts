/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { timeout } from '@vswork/core/common/async.js';
import { DisposableStore, toDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, observableValue } from '@vswork/core/common/observable.js';
import { URI } from '@vswork/core/common/uri.js';
import { mock } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IActionViewItemService } from '@vswork/platform/actions/browser/actionViewItemService.js';
import { isIMenuItem, isISubmenuItem, MenuId, MenuRegistry } from '@vswork/platform/actions/common/actions.js';
import { ICommandService } from '@vswork/platform/commands/common/commands.js';
import { IKeybindingService } from '@vswork/platform/keybinding/common/keybinding.js';
import { IQuickInputService } from '@vswork/platform/quickinput/common/quickInput.js';
import { ITelemetryService } from '@vswork/platform/telemetry/common/telemetry.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { IChatWidgetService } from '@vswork/workbench/contrib/chat/browser/chat.js';
import { ISessionsManagementService } from '@vswork/workbench/contrib/sessions/common/sessionsManagement.js';
import { IWorkbenchLayoutService } from '@vswork/workbench/services/layout/browser/layoutService.js';
import { IFocusedSessionHostService } from '@vswork/workbench/services/sessions/browser/sessionHost.js';
import { IChat, ISession } from '@vswork/workbench/services/sessions/common/session.js';
import {
    focusedSessionHostServiceOf,
    ITestSessionWithChat
} from '@vswork/workbench/tests/contrib/sessions/browser/sessionHostTestUtils.js';

// Side-effect import to trigger module-level menu registrations.
// Only import runScriptAction which registers the Run dropdown submenu;
// avoid chat.contribution.js and sessionsTerminalContribution.js which
// bootstrap heavy workbench contributions and leak disposables from
// KeybindingsRegistry in this lightweight test context.
import {
    RunScriptContribution,
    RunScriptDropdownMenuId
} from '../../../../src/contrib/chat/browser/runScriptAction.js';
import {
    ISessionsTasksService,
    ISessionTaskWithTarget
} from '../../../../src/contrib/chat/browser/sessionsTasksService.js';

const titleBarCenterRightMenu = MenuId.for('SessionsTitleBarCenterRight');

suite('RunScriptContribution', () => {
    ensureNoDisposablesAreLeakedInTestSuite();

    test('contributes run dropdown to TitleBarCenterRight before Open in VS Code', () => {
        const items = MenuRegistry.getMenuItems(titleBarCenterRightMenu);

        const runAction = items.find(
            (item) => isISubmenuItem(item) && item.submenu.id === 'AgentSessionsRunScriptDropdown'
        );

        assert.ok(runAction, 'run dropdown should be contributed to TitleBarCenterRight');
        assert.strictEqual(runAction.order, 6);
    });

    test(`the dropdown's configure actions are registered once, statically: switching between sessions with different tasks leaves every menu alone`, async () => {
        const store = new DisposableStore();
        const makeSession = (workingDirectory: URI | undefined) =>
            ({
                activeChat: constObservable({
                    workspace: constObservable({ folders: [{ root: URI.file('/r'), workingDirectory }] })
                })
            }) as unknown as ITestSessionWithChat;
        const withTasks = makeSession(URI.file('/r'));
        const withoutTasks = makeSession(undefined);
        const active = observableValue<ITestSessionWithChat | undefined>('active', withTasks);
        const tasksOf = (session: ITestSessionWithChat) =>
            session === withTasks
                ? ([
                      { task: { label: 'build', type: 'shell' }, target: 'workspace' }
                  ] as unknown as readonly ISessionTaskWithTarget[])
                : [];
        const instantiationService = store.add(new TestInstantiationService());
        instantiationService.stub(
            ISessionsManagementService,
            new (class extends mock<ISessionsManagementService>() {})()
        );
        instantiationService.stub(IFocusedSessionHostService, focusedSessionHostServiceOf(active));
        instantiationService.stub(
            ISessionsTasksService,
            new (class extends mock<ISessionsTasksService>() {
                override getSessionTasks(chat: ISession | IChat) {
                    return constObservable(tasksOf(chat === withTasks.activeChat.get() ? withTasks : withoutTasks));
                }
                override getPinnedTaskLabel() {
                    return constObservable(undefined);
                }
                override getBrowserUrl() {
                    return constObservable(undefined);
                }
                override getPinnedBrowser() {
                    return constObservable(false);
                }
            })()
        );
        instantiationService.stub(
            IActionViewItemService,
            new (class extends mock<IActionViewItemService>() {
                override register() {
                    return toDisposable(() => {});
                }
            })()
        );
        instantiationService.stub(IKeybindingService, new (class extends mock<IKeybindingService>() {})());
        instantiationService.stub(IQuickInputService, new (class extends mock<IQuickInputService>() {})());
        instantiationService.stub(IWorkbenchLayoutService, new (class extends mock<IWorkbenchLayoutService>() {})());
        instantiationService.stub(ITelemetryService, new (class extends mock<ITelemetryService>() {})());
        instantiationService.stub(IChatWidgetService, new (class extends mock<IChatWidgetService>() {})());
        instantiationService.stub(ICommandService, new (class extends mock<ICommandService>() {})());
        const menuChanges: string[] = [];
        store.add(MenuRegistry.onDidChangeMenu(() => menuChanges.push('changed')));
        const dropdownItems = () =>
            MenuRegistry.getMenuItems(RunScriptDropdownMenuId)
                .filter(isIMenuItem)
                .map((item) => ({
                    id: item.command.id,
                    group: item.group,
                    order: item.order,
                    when: item.when?.serialize()
                }));

        store.add(instantiationService.createInstance(RunScriptContribution));
        await timeout(0);
        const initialChanges = menuChanges.length;
        const before = dropdownItems();
        active.set(withoutTasks, undefined);
        active.set(withTasks, undefined);
        active.set(withoutTasks, undefined);
        await timeout(0);

        assert.deepStrictEqual(
            { items: before, same: dropdownItems(), menuChangesAfterSwitching: menuChanges.length - initialChanges },
            {
                items: [
                    {
                        id: 'workbench.action.agentSessions.configureDefaultRunAction',
                        group: '1_configure',
                        order: 0,
                        when: undefined
                    },
                    {
                        id: 'workbench.action.agentSessions.generateRunAction',
                        group: '1_configure',
                        order: 1,
                        when: undefined
                    }
                ],
                same: before,
                menuChangesAfterSwitching: 0
            }
        );
        store.dispose();
    });
});
