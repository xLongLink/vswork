/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, IDisposable } from '../../../../../../base/common/lifecycle.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../../platform/instantiation/common/instantiation.js';
import { ModelPickerToolbarsContribution, registerModelPickerAction } from '../../../browser/chat/modelPicker.js';
import { registerSharedChatInputComposerToolbar, SharedChatInputComposerContribution } from '../../../browser/chat/sharedChatInputComposerToolbar.js';

/**
 * Registers the controls of the new-session composers and of the session chats of an editor window's chat part, as the
 * Agents window has them, until the returned disposable is disposed: the composer's Add Context, model and
 * repository pickers, its repository controls, and the pickers of a running session's chat input.
 */
export function registerAgentsViewComposerControls(accessor: ServicesAccessor): IDisposable {
	const instantiationService = accessor.get(IInstantiationService);
	const store = new DisposableStore();
	store.add(registerSharedChatInputComposerToolbar());
	store.add(registerModelPickerAction());
	store.add(instantiationService.createInstance(SharedChatInputComposerContribution));
	store.add(instantiationService.createInstance(ModelPickerToolbarsContribution));
	return store;
}
