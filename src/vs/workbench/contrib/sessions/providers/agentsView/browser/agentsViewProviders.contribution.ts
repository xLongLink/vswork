/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { disposableTimeout } from '../../../../../../base/common/async.js';
import { Disposable, IDisposable, MutableDisposable, toDisposable } from '../../../../../../base/common/lifecycle.js';
import { InstantiationType } from '../../../../../../platform/instantiation/common/extensions.js';
import { registerEditorWindowSessionsSingleton } from '../../../browser/editorWindow/editorWindowSessionsServices.js';
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
import { IAgentsViewProvidersReleaseParticipant, IAgentsViewProvidersService } from '../../../browser/agentsView/agentsViewProviders.js';
import { registerAgentsViewComposerControls } from './agentsViewComposerControls.js';

/** How long the providers stay registered once nothing holds them, such as after neither a sessions list nor the chat part shows. */
export const AGENTS_VIEW_PROVIDERS_RELEASE_DELAY = 60_000;

export class AgentsViewProvidersService extends Disposable implements IAgentsViewProvidersService {

	declare readonly _serviceBrand: undefined;

	private _holds = 0;
	private readonly _registration = this._register(new MutableDisposable());
	private readonly _release = this._register(new MutableDisposable());

	constructor(
		@IInstantiationService private readonly _instantiationService: IInstantiationService,
	) {
		super();
	}

	private readonly _participants = new Set<IAgentsViewProvidersReleaseParticipant>();

	registerReleaseParticipant(participant: IAgentsViewProvidersReleaseParticipant): IDisposable {
		this._participants.add(participant);
		return toDisposable(() => this._participants.delete(participant));
	}

	acquire(): IDisposable {
		this._holds++;
		this._release.clear();
		this._registration.value ??= this._instantiationService.invokeFunction(registerAgentsViewComposerControls);
		let held = true;
		return toDisposable(() => {
			if (held) {
				held = false;
				if (--this._holds === 0 && !this._store.isDisposed) {
					this._releaseLater();
				}
			}
		});
	}

	private _releaseLater(): void {
		this._release.value = disposableTimeout(() => {
			this._release.clear();
			void this._releaseUnheld();
		}, AGENTS_VIEW_PROVIDERS_RELEASE_DELAY);
	}

	private async _releaseUnheld(): Promise<void> {
		if (this._holds > 0) {
			return;
		}
		const releasable = await Promise.all([...this._participants].map(participant => participant.prepareRelease()));
		if (this._store.isDisposed || this._holds > 0 || this._release.value) {
			return;
		}
		if (releasable.every(canRelease => canRelease)) {
			this._registration.clear();
		} else {
			this._releaseLater();
		}
	}
}

registerEditorWindowSessionsSingleton(IAgentsViewProvidersService, AgentsViewProvidersService, InstantiationType.Delayed);
