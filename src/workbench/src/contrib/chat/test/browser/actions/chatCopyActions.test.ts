/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import sinon from 'sinon';
import { $, append, ModifierKeyEmitter } from '../../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../../base/browser/window.js';
import { ActionRunner, IAction } from '../../../../../../base/common/actions.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { toDisposable } from '../../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../../base/test/common/utils.js';
import { MenuItemAction } from '../../../../../../platform/actions/common/actions.js';
import { ChatCopyActionViewItem } from '../../../browser/actions/chatCopyActions.js';
import { workbenchInstantiationService } from '../../../../../test/browser/workbenchTestServices.js';

suite('Chat copy action feedback', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	teardown(() => sinon.restore());

	test('shows temporary feedback only after a successful action run', async () => {
		store.add(toDisposable(() => ModifierKeyEmitter.disposeInstance()));
		const instantiationService = workbenchInstantiationService(undefined, store);
		const action = instantiationService.createInstance(
			MenuItemAction,
			{
				id: 'workbench.action.chat.copyItem',
				title: 'Copy',
				tooltip: 'Copy',
				icon: Codicon.copy
			},
			undefined,
			undefined,
			undefined,
			undefined
		);
		const viewItem = store.add(instantiationService.createInstance(ChatCopyActionViewItem, action, undefined));
		const container = append(mainWindow.document.body, $('div'));
		store.add(toDisposable(() => container.remove()));
		let shouldFail = true;
		const actionRunner = store.add(
			new (class extends ActionRunner {
				protected override async runAction(_action: IAction): Promise<void> {
					if (shouldFail) {
						throw new Error('Copy failed');
					}
				}
			})()
		);
		viewItem.actionRunner = actionRunner;
		viewItem.render(container);

		const clock = sinon.useFakeTimers();
		await actionRunner.run(action);
		const failedState = {
			copied: viewItem.element?.classList.contains('copied') ?? false,
			label: viewItem.element?.getAttribute('aria-label')
		};

		shouldFail = false;
		await actionRunner.run(action);
		const successState = {
			copied: viewItem.element?.classList.contains('copied') ?? false,
			label: viewItem.element?.getAttribute('aria-label')
		};
		clock.tick(1200);
		const resetState = {
			copied: viewItem.element?.classList.contains('copied') ?? false,
			label: viewItem.element?.getAttribute('aria-label')
		};

		assert.deepStrictEqual(
			{ failedState, successState, resetState },
			{
				failedState: { copied: false, label: 'Copy' },
				successState: { copied: true, label: 'Copied' },
				resetState: { copied: false, label: 'Copy' }
			}
		);
	});
});
